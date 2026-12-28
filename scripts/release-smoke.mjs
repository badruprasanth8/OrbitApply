/**
 * Release validation — verifies the published artifacts users actually
 * download: installers exist and download with sane sizes, docker images are
 * multi-arch. Catches "release pipeline produced nothing/broken" regressions
 * that unit tests cannot see.
 *
 * Usage: node scripts/release-smoke.mjs [tag]   (default: latest release)
 */
const REPO = 'badruprasanth8/resume-scan';
let failures = 0;
const check = (name, ok, detail = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ` — ${detail}` : ''}`);
  if (!ok) failures += 1;
};

import { execSync } from 'node:child_process';

function ghToken() {
  if (process.env.GH_TOKEN || process.env.GITHUB_TOKEN) return process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN;
  try { return execSync('gh auth token', { encoding: 'utf8', stdio: ['pipe', 'pipe', 'ignore'] }).trim(); } catch { return null; }
}
const TOKEN = ghToken();

async function ghJson(url) {
  const res = await fetch(url, { headers: { 'user-agent': 'resume-scan-release-smoke', accept: 'application/vnd.github+json', ...(TOKEN ? { authorization: `Bearer ${TOKEN}` } : {}) } });
  if (!res.ok) return { status: res.status, json: null };
  return { status: res.status, json: await res.json() };
}

const tag = process.argv[2];
const relUrl = tag
  ? `https://api.github.com/repos/${REPO}/releases/tags/${tag}`
  : `https://api.github.com/repos/${REPO}/releases/latest`;
const { status, json: release } = await ghJson(relUrl);
check('release metadata fetchable', status === 200 && !!release, `got ${status}`);
if (!release) process.exit(1);

console.log(`validating ${release.tag_name} — ${release.assets.length} assets`);

const assets = release.assets ?? [];
const byName = (re) => assets.filter((a) => re.test(a.name));

// installers per platform — a release missing any of these is broken for that OS
const windows = byName(/\.exe$/i);
check('Windows installer present', windows.length > 0, windows.map((a) => a.name).join(', ') || 'none');
const mac = byName(/\.dmg$/i);
check('mac installer (.dmg) present', mac.length > 0, mac.map((a) => a.name).join(', ') || 'none — mac lane known-flaky, see release notes');
const linux = byName(/\.AppImage$|\.deb$/i);
check('Linux installer present', linux.length > 0, linux.map((a) => a.name).join(', ') || 'none');

// download a small ranged chunk of the windows installer to prove the asset is real
if (windows.length > 0) {
  const a = windows[0];
  check('installer size sane (>20MB — a real electron bundle)', a.size > 20 * 1024 * 1024, `${(a.size / 1024 / 1024).toFixed(0)}MB`);
  const dl = await fetch(a.browser_download_url, { headers: { range: 'bytes=0-1023' }, redirect: 'follow' });
  check('installer downloadable (ranged GET)', [200, 206].includes(dl.status), `got ${dl.status}`);
  if ([200, 206].includes(dl.status)) {
    const buf = Buffer.from(await dl.arrayBuffer());
    check('installer is a real binary (MZ header)', buf[0] === 0x4d && buf[1] === 0x5a, buf.slice(0, 2).toString('hex'));
  }
}

// docker images multi-arch — the hosted service depends on arm64 existing
const pkg = await ghJson(`https://api.github.com/orgs/badruprasanth8/packages?package_type=container`);
// org-level listing 404s for user accounts; fall back to the public ghcr token probe
const tokenRes = await fetch('https://ghcr.io/token?scope=repository:badruprasanth8/resume-scan-backend:pull');
const { token } = await tokenRes.json().catch(() => ({}));
if (token) {
  const manifest = await fetch(`https://ghcr.io/v2/badruprasanth8/resume-scan-backend/manifests/${release.tag_name.replace(/^v/, '')}`, {
    headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json' },
  });
  if (manifest.status === 200) {
    const idx = await manifest.json();
    const archs = (idx.manifests ?? []).map((m) => `${m.platform?.os}/${m.platform?.architecture}`);
    check('backend image multi-arch (amd64+arm64)', archs.includes('linux/amd64') && archs.includes('linux/arm64'), archs.join(', ') || 'single-arch');
  } else {
    // tag may use the v-prefixed form — either way a missing manifest is a finding
    const alt = await fetch(`https://ghcr.io/v2/badruprasanth8/resume-scan-backend/manifests/${release.tag_name}`, {
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json' },
    });
    check('backend image manifest published', alt.status === 200, `got ${manifest.status}/${alt.status}`);
  }
} else {
  check('ghcr token obtainable', false, 'anonymous pull token failed');
}

if (failures > 0) {
  console.error(`\n${failures} release check(s) failed`);
  process.exit(1);
}
console.log('\nall release checks passed');
