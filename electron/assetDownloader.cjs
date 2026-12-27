/**
 * First-run asset downloader for the resume-scan desktop shell.
 *
 * Ensures two heavy runtime assets exist under <userData>/orbit-assets/:
 *   1. Playwright Chromium browser binary  (orbit-assets/browsers/...)
 *   2. ONNX model weights for Xenova/all-MiniLM-L6-v2 (orbit-assets/models/Xenova/all-MiniLM-L6-v2/...)
 *
 * Never throws, never blocks app startup — everything runs in the background
 * and reports progress through the supplied callback, which main.cjs forwards
 * to the renderer as 'asset-download-progress' events.
 *
 * Progress event shape:
 *   { asset: 'chromium' | 'minilm', phase: 'checking' | 'downloading' | 'installing' | 'done' | 'error' | 'skipped',
 *     percent?: number, detail?: string }
 */
const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const { spawn } = require('node:child_process');

const HF_BASE = 'https://huggingface.co/Xenova/all-MiniLM-L6-v2/resolve/main';
const MODEL_FILES = [
  'config.json',
  'tokenizer.json',
  'tokenizer_config.json',
  'onnx/model_quantized.onnx',
];

function fileExistsNonEmpty(p) {
  try {
    return fs.existsSync(p) && fs.statSync(p).size > 0;
  } catch {
    return false;
  }
}

function downloadFile(url, dest, onBytes) {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    const tmp = `${dest}.part`;
    const out = fs.createWriteStream(tmp);
    const request = (u, redirectsLeft) => {
      https.get(u, { headers: { 'User-Agent': 'orbit-apply-desktop' } }, (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirectsLeft > 0) {
          res.resume();
          // CDN redirects may be relative; https.get requires an absolute URL.
          let redirectUrl;
          try {
            redirectUrl = new URL(res.headers.location, u).toString();
          } catch (err) {
            return reject(err);
          }
          return request(redirectUrl, redirectsLeft - 1);
        }
        if (res.statusCode !== 200) {
          res.resume();
          return reject(new Error(`HTTP ${res.statusCode} for ${url}`));
        }
        const total = Number(res.headers['content-length'] || 0);
        let received = 0;
        res.on('data', (chunk) => {
          received += chunk.length;
          onBytes?.(received, total);
        });
        res.pipe(out);
        out.on('finish', () => {
          out.close(() => {
            try {
              fs.renameSync(tmp, dest);
              resolve(dest);
            } catch (err) {
              reject(err);
            }
          });
        });
        out.on('error', reject);
      }).on('error', reject);
    };
    request(url, 5);
  });
}

function chromiumPresent(browsersDir) {
  // Playwright lays out browsers as chromium-<rev>/chrome-win/chrome.exe (win),
  // chromium-<rev>/chrome-mac/... (mac), chromium-<rev>/chrome-linux/chrome (linux).
  try {
    if (!fs.existsSync(browsersDir)) return false;
    for (const entry of fs.readdirSync(browsersDir)) {
      if (!/^chromium/i.test(entry)) continue;
      const dir = path.join(browsersDir, entry);
      const candidates = [
        path.join(dir, 'chrome-win', 'chrome.exe'),
        path.join(dir, 'chrome-linux', 'chrome'),
        path.join(dir, 'chrome-mac', 'Chromium.app'),
        path.join(dir, 'chrome-mac-arm64', 'Chromium.app'),
      ];
      if (candidates.some((c) => fs.existsSync(c))) return true;
    }
  } catch { /* fall through */ }
  return false;
}

function installChromium(browsersDir, emit) {
  return new Promise((resolve) => {
    // Use playwright-core's own installer so versions always match the runtime dep.
    const cli = path.join(__dirname, '..', 'node_modules', 'playwright-core', 'cli.js');
    if (!fs.existsSync(cli)) {
      emit({ asset: 'chromium', phase: 'error', detail: 'playwright-core not installed' });
      return resolve(false);
    }
    emit({ asset: 'chromium', phase: 'downloading', percent: 0, detail: 'starting chromium download' });
    const child = spawn(process.execPath, [cli, 'install', 'chromium'], {
      env: { ...process.env, PLAYWRIGHT_BROWSERS_PATH: browsersDir },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let lastPercent = 0;
    const parseLine = (line) => {
      const m = line.match(/(\d{1,3})%/);
      if (m) {
        lastPercent = Math.min(99, parseInt(m[1], 10));
        emit({ asset: 'chromium', phase: 'downloading', percent: lastPercent, detail: line.trim().slice(0, 160) });
      }
    };
    child.stdout.on('data', (d) => String(d).split(/\r?\n/).forEach(parseLine));
    child.stderr.on('data', (d) => String(d).split(/\r?\n/).forEach(parseLine));
    child.on('error', (err) => {
      emit({ asset: 'chromium', phase: 'error', detail: err.message });
      resolve(false);
    });
    child.on('close', (code) => {
      const ok = code === 0 && chromiumPresent(browsersDir);
      emit(ok
        ? { asset: 'chromium', phase: 'done', percent: 100 }
        : { asset: 'chromium', phase: 'error', detail: `installer exited with code ${code}` });
      resolve(ok);
    });
  });
}

async function ensureMiniLm(modelsRoot, emit) {
  const targetDir = path.join(modelsRoot, 'Xenova', 'all-MiniLM-L6-v2');
  const missing = MODEL_FILES.filter((f) => !fileExistsNonEmpty(path.join(targetDir, f)));
  if (missing.length === 0) {
    emit({ asset: 'minilm', phase: 'skipped', percent: 100, detail: 'model already present' });
    return true;
  }
  emit({ asset: 'minilm', phase: 'downloading', percent: 0, detail: `fetching ${missing.length} model files` });
  try {
    let done = 0;
    for (const rel of missing) {
      const dest = path.join(targetDir, rel);
      await downloadFile(`${HF_BASE}/${rel}`, dest, (received, total) => {
        const filePct = total > 0 ? received / total : 0;
        const overall = Math.round(((done + filePct) / missing.length) * 100);
        emit({ asset: 'minilm', phase: 'downloading', percent: overall, detail: rel });
      });
      done += 1;
      emit({ asset: 'minilm', phase: 'downloading', percent: Math.round((done / missing.length) * 100), detail: rel });
    }
    emit({ asset: 'minilm', phase: 'done', percent: 100 });
    return true;
  } catch (err) {
    emit({ asset: 'minilm', phase: 'error', detail: err.message });
    return false;
  }
}

function modelPresent(modelsRoot) {
  const targetDir = path.join(modelsRoot, 'Xenova', 'all-MiniLM-L6-v2');
  return MODEL_FILES.every((f) => fileExistsNonEmpty(path.join(targetDir, f)));
}

/**
 * @param {string} assetsDir  usually path.join(app.getPath('userData'), 'orbit-assets')
 * @param {(event: object) => void} emit  progress callback (must be safe to call often)
 */
async function ensureAssets(assetsDir, emit = () => {}) {
  const browsersDir = path.join(assetsDir, 'browsers');
  const modelsRoot = path.join(assetsDir, 'models');
  try {
    fs.mkdirSync(browsersDir, { recursive: true });
    fs.mkdirSync(modelsRoot, { recursive: true });

    // Run both downloads concurrently — they're independent.
    const chromiumTask = (async () => {
      emit({ asset: 'chromium', phase: 'checking' });
      if (chromiumPresent(browsersDir)) {
        emit({ asset: 'chromium', phase: 'skipped', percent: 100, detail: 'browser already present' });
        return true;
      }
      return installChromium(browsersDir, emit);
    })();
    const modelTask = (async () => {
      emit({ asset: 'minilm', phase: 'checking' });
      return ensureMiniLm(modelsRoot, emit);
    })();
    const [chromiumOk, modelOk] = await Promise.all([chromiumTask, modelTask]);
    return { chromiumOk, modelOk };
  } catch (err) {
    try { emit({ asset: 'chromium', phase: 'error', detail: err.message }); } catch { /* noop */ }
    return { chromiumOk: false, modelOk: false };
  }
}

function getAssetStatus(assetsDir) {
  const browsersDir = path.join(assetsDir, 'browsers');
  const modelsRoot = path.join(assetsDir, 'models');
  return {
    assetsDir,
    chromium: chromiumPresent(browsersDir) ? 'ready' : 'missing',
    minilm: modelPresent(modelsRoot) ? 'ready' : 'missing',
  };
}

module.exports = { ensureAssets, getAssetStatus };
