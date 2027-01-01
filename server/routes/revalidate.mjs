// posting-liveness revalidation: enterprise reqs close and repost under new
// ids constantly — a tracked application pointing at a dead req silently
// strands the user's pipeline. tracked rows are few (a user cares about
// dozens at most), so targeted probing is cheap and honest. death is only
// ever asserted on POSITIVE evidence (an authoritative 404 from the ATS's
// own API); network failures, throttles and unknown ATSs all report
// 'unknown' — never a false death sentence.
function parseWorkdayUrl(url) {
  const m = String(url).match(/^https?:\/\/([a-z0-9-]+)\.(wd\d+)\.myworkdayjobs\.com\/(?:en-US\/|[a-z-]+\/)?([^/]+)\/job\/(.+)$/i);
  if (!m) return null;
  return { tenant: m[1], wdHost: m[2], site: m[3], path: m[4] };
}

function parseGreenhouseUrl(url) {
  // both hosts serve the same postings: boards.greenhouse.io is the legacy
  // board host, job-boards.greenhouse.io the current one (embeds and most
  // direct links). the boards-api probe is authoritative for either.
  const m = String(url).match(/^https?:\/\/(?:boards|job-boards)\.greenhouse\.io\/([^/]+)\/jobs\/(\d+)/i);
  if (!m) return null;
  return { tenant: m[1], jobId: m[2] };
}

function parseLeverUrl(url) {
  const m = String(url).match(/^https?:\/\/jobs\.lever\.co\/([^/]+)\/([a-f0-9-]+)/i);
  if (!m) return null;
  return { tenant: m[1], postingId: m[2] };
}

const WORKDAY_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

async function probeJson(probeUrl, ua) {
  try {
    const resp = await fetch(probeUrl, {
      headers: { Accept: 'application/json', ...(ua ? { 'User-Agent': ua } : {}) },
      signal: AbortSignal.timeout(10000),
    });
    if (resp.status === 404) return { status: 404 };
    if (!resp.ok) return { status: resp.status };
    return { status: resp.status, body: await resp.json().catch(() => null) };
  } catch {
    return { status: -1 };
  }
}

export async function revalidatePostingUrl(url) {
  const wd = parseWorkdayUrl(url);
  if (wd) {
    const probe = `https://${wd.tenant}.${wd.wdHost}.myworkdayjobs.com/wday/cxs/${wd.tenant}/${wd.site}/job/${wd.path}`;
    const r = await probeJson(probe, WORKDAY_UA);
    if (r.status === 404) return { url, liveness: 'dead', evidence: 'workday cxs 404' };
    if (r.status === 200 && r.body?.jobPostingInfo) return { url, liveness: 'alive', evidence: 'workday cxs jobpostinfo present' };
    return { url, liveness: 'unknown', evidence: `workday probe inconclusive (${r.status})` };
  }
  const gh = parseGreenhouseUrl(url);
  if (gh) {
    const probe = `https://boards-api.greenhouse.io/v1/boards/${gh.tenant}/jobs/${gh.jobId}`;
    const r = await probeJson(probe);
    if (r.status === 404) return { url, liveness: 'dead', evidence: 'greenhouse api 404' };
    if (r.status === 200 && r.body?.id) return { url, liveness: 'alive', evidence: 'greenhouse api job present' };
    return { url, liveness: 'unknown', evidence: `greenhouse probe inconclusive (${r.status})` };
  }
  const lever = parseLeverUrl(url);
  if (lever) {
    const probe = `https://api.lever.co/v0/postings/${lever.tenant}/${lever.postingId}`;
    const r = await probeJson(probe);
    if (r.status === 404) return { url, liveness: 'dead', evidence: 'lever api 404' };
    if (r.status === 200 && r.body?.id) return { url, liveness: 'alive', evidence: 'lever api posting present' };
    return { url, liveness: 'unknown', evidence: `lever probe inconclusive (${r.status})` };
  }
  return { url, liveness: 'unknown', evidence: 'unrecognized ATS — no authoritative probe' };
}

export function registerRevalidateRoutes(app) {
  app.post('/api/jobs/revalidate', async (req, res) => {
    const urls = Array.isArray(req.body?.urls) ? req.body.urls.filter((u) => typeof u === 'string' && /^https?:\/\//i.test(u)).slice(0, 10) : [];
    if (urls.length === 0) return res.status(400).json({ ok: false, error: 'urls[] required (max 10)' });
    const results = await Promise.all(urls.map((u) => revalidatePostingUrl(u).catch(() => ({ url: u, liveness: 'unknown', evidence: 'probe error' }))));
    res.json({ ok: true, results });
  });
}
