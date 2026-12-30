// moved verbatim from server/index.mjs — file-size decomposition (#160).
// pure move, zero behavior change.

import { getApplyConfig, saveApplyConfig, getSchedulerStatus } from '../automation/applyScheduler.mjs';

export function registerApplyRoutes(app) {
app.get('/api/apply/scheduler-status', (req, res) => {
  const scheduler = getSchedulerStatus();
  res.json({ ok: true, scheduler, domains: scheduler.domains, queuedTotal: scheduler.queuedTotal, deferredCount: scheduler.deferredCount, daily: scheduler.daily });
});

app.get('/api/apply/config', (req, res) => {
  const config = getApplyConfig();
  // reviewBeforeSending is architecturally true: the workflow engine never
  // books an application without submit evidence — anything unverified parks
  // at awaiting_human_review for an explicit human decision.
  res.json({ ok: true, config, reviewBeforeSending: true, dailyCap: config.dailyCap, pacing: config.pacing, daily: getSchedulerStatus().daily });
});

app.put('/api/apply/config', (req, res) => {
  const body = req.body ?? {};
  // the pacing config is the mechanism that keeps shared-infrastructure
  // users from torching the service ip on job boards — it must reject bad
  // input honestly, never silently coerce: a string cap used to zero the
  // user's daily budget, a huge one to abolish it entirely.
  if ('dailyCap' in body) {
    const cap = body.dailyCap;
    if (typeof cap !== 'number' || !Number.isFinite(cap) || cap < 1 || cap > 200) {
      return res.status(400).json({ ok: false, code: 'invalid', error: 'dailyCap must be a number between 1 and 200' });
    }
  }
  if (body.pacing != null) {
    const p = body.pacing;
    const validPace = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 1 && v <= 5000;
    if (typeof p !== 'object' || p == null
      || ('minMsPerChar' in p && !validPace(p.minMsPerChar))
      || ('maxMsPerChar' in p && !validPace(p.maxMsPerChar))
      || (validPace(p.minMsPerChar) && validPace(p.maxMsPerChar) && p.minMsPerChar > p.maxMsPerChar)) {
      return res.status(400).json({ ok: false, code: 'invalid', error: 'pacing must be positive millisecond values, min not above max' });
    }
  }
  const update = {};
  if ('dailyCap' in body) update.dailyCap = Math.round(body.dailyCap);
  if (body.pacing && typeof body.pacing === 'object') update.pacing = body.pacing;
  if (body.resetUsage === true) update.resetUsage = true;
  if (body.usageByDay && typeof body.usageByDay === 'object') update.usageByDay = body.usageByDay;
  const config = saveApplyConfig(update);
  res.json({ ok: true, config, dailyCap: config.dailyCap, pacing: config.pacing, daily: getSchedulerStatus().daily });
});
}
