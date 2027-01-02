// activity-timeline routes — extracted verbatim from server/index.mjs as
// part of the file-size decomposition (#160). pure moves, zero behavior
// change; handlers carry their own dynamic imports.

export function registerActivityRoutes(app) {
app.get('/api/activity', async (req, res) => {
  try {
    const { queryActivity } = await import('../services/activityTimeline.mjs');
    const { queryActivityEvents } = await import('../services/activityEvents.mjs');
    const result = queryActivity({
      search: String(req.query.search ?? ''),
      status: String(req.query.status ?? ''),
      portal: String(req.query.portal ?? ''),
      location: String(req.query.location ?? ''),
      mode: String(req.query.mode ?? ''),
      dateFrom: String(req.query.dateFrom ?? ''),
      dateTo: String(req.query.dateTo ?? ''),
      page: Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1),
      pageSize: Math.min(100, Math.max(1, parseInt(String(req.query.pageSize ?? '25'), 10) || 25)),
    });
    // merge the durable extension-session milestones — the complete audit
    // arc (scanned → pinned → tailored → paused-for-human → confirmed)
    // rides the same timeline the applications feed renders
    const sessionEvents = queryActivityEvents({ limit: 100 }).map((e) => ({
      id: e.id,
      type: e.type,
      company: e.company ?? '',
      jobTitle: e.jobTitle ?? '',
      portal: 'extension',
      location: '',
      targetMode: 'session',
      status: 'session',
      timestamp: e.at,
      confirmationCode: '',
      matchScore: null,
      matchDelta: null,
      accountLabel: '',
      snapshot: null,
      detail: e.detail ?? '',
      url: e.url ?? '',
      sessionEvent: true,
    }));
    result.events = [...result.events, ...sessionEvents]
      .sort((a, b) => String(b.timestamp).localeCompare(String(a.timestamp)));
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'activity query failed' });
  }
});
app.get('/api/activity/session-events', async (req, res) => {
  try {
    const { queryActivityEvents } = await import('../services/activityEvents.mjs');
    res.json({ ok: true, events: queryActivityEvents({ limit: Math.min(200, parseInt(String(req.query.limit ?? '100'), 10) || 100) }) });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'session events query failed' });
  }
});
app.delete('/api/activity', async (req, res) => {
  try {
    // user-requested data control (#489): the activity timeline merges the
    // applications ledger and the extension-session event log. clearing is a
    // deliberate, destructive privacy action — both tables empty, nothing
    // else in the workspace is touched. the applied tracker rides its own
    // ledger and is unaffected.
    const { clearActivityEvents } = await import('../services/activityEvents.mjs');
    const { clearApplicationsTimeline } = await import('../services/activityTimeline.mjs');
    const events = clearActivityEvents();
    const apps = clearApplicationsTimeline();
    res.json({ ok: true, cleared: { sessionEvents: events, applicationEvents: apps } });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'activity clear failed' });
  }
});
}
