// company-directory routes — extracted verbatim from server/index.mjs as
// part of the file-size decomposition (#160). pure moves, zero behavior
// change. the handlers carry their own dynamic imports; the only injected
// dependency is loadState for the active-profile affinity scoring.

import crypto from 'node:crypto';
import { loadState } from '../state/workspace.mjs';

export function registerCompanyRoutes(app) {
app.get('/api/companies/facets', async (req, res) => {
  try {
    const { distinctCompanyFacets, companyCount, seedCompanyDirectory } = await import('../services/companyDirectory.mjs');
    seedCompanyDirectory();
    res.json({ ok: true, ...distinctCompanyFacets(), count: companyCount() });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'facets failed' });
  }
});
app.get('/api/companies', async (req, res) => {
  try {
    const { queryCompanyRows, computeAffinities, seedCompanyDirectory, companyDirectoryVersion, companyResultCacheGet, companyResultCacheSet } = await import('../services/companyDirectory.mjs');
    seedCompanyDirectory();
    const search = String(req.query.search ?? '');
    const city = String(req.query.city ?? '');
    const industry = String(req.query.industry ?? '');
    const atsPortal = String(req.query.atsPortal ?? '');
    const locations = String(req.query.locations ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    const page = Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1);
    const pageSize = Math.min(100, Math.max(1, parseInt(String(req.query.pageSize ?? '25'), 10) || 25));
    const minAffinity = Math.max(0, parseInt(String(req.query.minAffinity ?? '0'), 10) || 0);
    const sortByAffinity = req.query.sortByAffinity !== 'false';

    // semantic affinity scored server-side against the ACTIVE profile � embeddings
    // cached in SQLite so only the first scan pays the embedding cost
    const state = loadState();
    const activeProfile = Array.isArray(state.profiles)
      ? (state.profiles.find((pr) => pr?.id === (state.activeProfileId ?? state.profiles[0]?.id)) ?? state.profile)
      : state.profile;
    // single scan: one query for the full filtered set, affinities scored on
    // EVERY row (previously only the first page got scored — companies beyond
    // it silently sank to affinity 0), then sort/paginate in memory.
    // Repeat views of the same filter+profile+data-version are served from a
    // result cache — dashboards re-query identical filter sets constantly, and
    // the version probe (count + seeded watermark) invalidates honestly when
    // the directory changes.
    const _t = process.env.ORBIT_DEBUG_TIMING ? { t0: Date.now() } : null;
    const ver = companyDirectoryVersion();
    if (_t) _t.ver = Date.now();
    const cacheKey = JSON.stringify({
      v: ver, s: search, c: city, i: industry, a: atsPortal, l: locations,
      m: minAffinity, sa: sortByAffinity,
      p: crypto.createHash('sha1').update(JSON.stringify({
        h: activeProfile?.headline ?? '', sk: activeProfile?.skills ?? [], su: activeProfile?.summary ?? '', tr: activeProfile?.targetRoles ?? [],
      })).digest('hex'),
    });
    if (_t) _t.key = Date.now();
    let filtered = companyResultCacheGet(cacheKey);
    if (_t) { _t.cache = Date.now(); _t.hit = !!filtered; }
    if (!filtered) {
      const allRows = queryCompanyRows({ search, city, industry, atsPortal, locations });
      const affinityMap = await computeAffinities(allRows, activeProfile ?? {});
      for (const r of allRows) r.affinity = affinityMap.get(r.id) ?? 0;
      filtered = allRows;
      if (minAffinity > 0) filtered = allRows.filter((r) => r.affinity >= minAffinity);
      if (sortByAffinity) filtered = [...filtered].sort((a, b) => b.affinity - a.affinity || a.name.localeCompare(b.name));
      companyResultCacheSet(cacheKey, filtered);
    }
    if (_t) _t.score = Date.now();
    const total = filtered.length;
    const pages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(pages, page);
    const start = (safePage - 1) * pageSize;
    const result = { rows: filtered.slice(start, start + pageSize), total, page: safePage, pageSize, pages };
    if (_t) res.setHeader('X-Debug-Timing', `loadstate+pre:${_t.t0 ? '?' : 0} ver:${_t.ver - _t.t0} key:${_t.key - _t.ver} cache:${_t.cache - _t.key} hit:${_t.hit} score:${_t.score - _t.cache}`);
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'companies query failed' });
  }
});
app.post('/api/companies/queue', async (req, res) => {
  try {
    const ids = Array.isArray(req.body?.ids) ? req.body.ids : [];
    if (ids.length === 0) return res.status(400).json({ ok: false, error: 'ids array required' });
    const { getCompaniesByIds } = await import('../services/companyDirectory.mjs');
    const companies = getCompaniesByIds(ids);
    const queuedAt = new Date().toISOString();
    const queue = companies.map((co) => ({
      id: 'cq-' + co.id,
      companyId: co.id,
      company: co.name,
      city: co.city,
      careersUrl: co.careersUrl,
      atsPortal: co.atsPortal,
      status: 'queued',
      queuedAt,
      targetMode: 'company',
    }));
    res.json({ ok: true, queued: queue.length, companies: queue });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'queue failed' });
  }
});
}
