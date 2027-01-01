import express from 'express';
import compression from 'compression';
import cors from 'cors';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { getSystemResources } from './system/resources.mjs';
import { registerDocsRoutes } from './docsServer.mjs';
import { loadPlatformConfig, updatePlatformConfig, evaluateLowSpec, activeLlmProvider } from './config/platformConfig.mjs';
import { describeProviders } from './ai/llmClient.mjs';
import { getStagehandCapabilities } from './automation/stagehandRunner.mjs';
import {
  initDbosEngine,
  getDbosStatus,
  listDurableWorkflows,
  startDurableApplyWorkflow,
  resumeWorkflowWithEmailOtp,
  submitOtpCodeAction,
  resendOtpAction,
  restartOtpStepAction,
  resumeWorkflowWithHumanInput,
  listAwaitingHumanInputWorkflows,
  createDeferredWorkflow,
  newWorkflowId,
} from './workflows/dbosEngine.mjs';
import { getFormAiStatus, warmupHfModel, analyzeAndMapForm, extractFormFieldsFromHtml } from './ai/formIntelligence.mjs';
import { analyzeJdAgainstProfile, curateResumeFromGraph, detectPortalType } from './ai/jdCurator.mjs';
import { createTempEmail, listTempEmailMessages, listTempInboxes } from './email/tempEmail.mjs';
import { runE2eSuite } from './test-ats/portals.mjs';
import { getStagehandEngineStatus, setStagehandState, incrementRuns } from './automation/engineStatus.mjs';
import { mountExtensionBridge, ALLOWED_ORIGIN } from './extension/bridge.mjs';
import { mountEventStream, emitEvent } from './services/eventBus.mjs';
import {
  getApplyConfig,
  saveApplyConfig,
  getSchedulerStatus,
  reserveDailySubmission,
  runWithDomainMutex,
  extractAtsDomain,
} from './automation/applyScheduler.mjs';
import { getAutomationTelemetrySummary } from './automation/telemetry.mjs';
import { storeHumanInputAnswers } from './workflows/humanInput.mjs';
import {
  loadWorkspaceStateSync,
  saveWorkspaceStateSync,
  insertApplicationSync,
  persistApplicationSnapshot,
  getApplicationSnapshot,
  getStoreKind,
} from './state/store.mjs';
import { registerHiringRoutes } from './hiring/routes.mjs';
import { registerConfigRoutes } from './routes/config.mjs';
import { registerApplyRoutes } from './routes/apply.mjs';
import { registerCapabilityRoutes } from './routes/capabilities.mjs';
import { registerExtractionRoutes } from './routes/extraction.mjs';
import { registerCopilotRoutes } from './routes/copilot.mjs';
import { extractionJobs, sweepExtractionJobs, runLlmExtraction, adoptExtractionPromise, newExtractionJobId, startExtractionJob } from './extraction/jobs.mjs';
import { registerScanRoutes } from './routes/scan.mjs';
import { registerRevalidateRoutes } from './routes/revalidate.mjs';
import { rankJobsForUser } from './jobs/ranking.mjs';
import { registerVaultRoutes } from './routes/vault.mjs';
import { registerPurgeRoutes } from './routes/purge.mjs';
import { registerTempEmailRoutes } from './routes/tempEmail.mjs';
import { registerExportRoutes } from './routes/export.mjs';
import { persistApplication, registerApplicationRoutes } from './routes/applications.mjs';
import { registerQaMemoryRoutes } from './routes/qaMemory.mjs';
import { registerAnalysisRoutes } from './routes/analysis.mjs';
import { registerCompanyRoutes } from './routes/companies.mjs';
import { registerActivityRoutes } from './routes/activity.mjs';
import { registerTestAtsRoutes } from './routes/testAts.mjs';
import { registerRegistryRoutes } from './routes/registry.mjs';
import { registerSkillsRoutes } from './routes/skills.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = process.env.ORBIT_DATA_DIR ? path.resolve(process.env.ORBIT_DATA_DIR) : path.join(__dirname, '..', 'data');
const STATE_FILE = path.join(DATA_DIR, 'workspace-state.json');


function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
}

const allowedBackendHostnames = new Set(
  (process.env.RESUMESCAN_ALLOWED_HOSTS ?? 'localhost,127.0.0.1,::1,0.0.0.0,backend,host.docker.internal')
    .split(',')
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean),
);

function hostnameFromHeader(host) {
  try {
    return new URL(`http://${host}`).hostname.toLowerCase().replace(/^\[|\]$/g, '');
  } catch {
    return null;
  }
}

function allowedRequestHost(req) {
  const hostname = hostnameFromHeader(String(req.headers.host ?? ''));
  return hostname != null && allowedBackendHostnames.has(hostname);
}

import { defaultState, loadState, saveState } from './state/workspace.mjs';

import { extractSkills, estimateSalary, parseSalaryText, formatSalary, detectSalaryCurrency, convertSalary, normalizeJob } from './jobs/normalize.mjs';
import { scanRemotive, scanAdzuna, scanArbeitnow, scanJobicy, scanRemoteOk } from './jobs/adapters.mjs';
import { segmentExperienceSpine, reconcileExperienceSpine } from './extraction/spine.mjs';
export { segmentExperienceSpine, reconcileExperienceSpine };
import { guardExtractedProfileFacts } from './extraction/factGuard.mjs';



export function createApp() {
  const app = express();
  // Boot-time orphan scan/recovery marking (fire-and-forget; endpoints also
  // await initialization before reading durable workflow state).
  void initDbosEngine().catch((err) => {
    console.warn('[dbos] boot initialization failed:', err instanceof Error ? err.message : err);
  });
  // DNS-rebinding guard: the local-first API is not a public web service by
  // default. Browsers may omit Origin on same-origin GETs, so the Host header
  // must also name a local/operator-approved hostname.
  app.use((req, res, next) => {
    if (!allowedRequestHost(req)) return res.status(403).json({ ok: false, error: 'host-not-allowed' });
    next();
  });

  // CORS: only same-machine origins (the local dashboard, vite dev server,
  // paired chrome-extension) may read responses. Anything else gets no ACAO
  // header, so a random website's fetch can never read vault/state payloads.
  app.use(cors({
    origin: (origin, cb) => cb(null, !origin || ALLOWED_ORIGIN.test(origin)),
    optionsSuccessStatus: 204,
  }));
  app.use(express.json({ limit: '24mb' })); // 24mb: base64-inflated 12MB resume files must reach the extractor's own honest size guard rather than dying as an HTML error page

  // Origin gate for every /api route: the API carries PII and credential
  // material, so browser requests must provably come from the local dashboard
  // or a paired extension. Requests with no Origin at all (curl, vitest,
  // server-side probes) pass — they already need local filesystem access to
  // do anything the state file wouldn't allow anyway.
  app.use('/api', (req, res, next) => {
    const origin = String(req.headers.origin ?? '');
    if (origin && !ALLOWED_ORIGIN.test(origin)) {
      return res.status(403).json({ ok: false, error: 'origin-not-allowed' });
    }
    next();
  });

  // Cost/abuse guardrails for CPU- and model-bound endpoints. The compose file
  // is loopback-only by default, but these limits keep OCR/LLM work bounded if
  // an operator deliberately fronts the API with a public reverse proxy.
  const rateBuckets = new Map();
  const rateLimit = (bucketName, limit, windowMs) => (req, res, next) => {
    const now = Date.now();
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${bucketName}:${ip}`;
    let bucket = rateBuckets.get(key);
    if (!bucket || now >= bucket.resetAt) {
      bucket = { count: 0, resetAt: now + windowMs };
      rateBuckets.set(key, bucket);
    }
    bucket.count += 1;
    if (rateBuckets.size > 5000) {
      for (const [k, v] of rateBuckets) if (now >= v.resetAt) rateBuckets.delete(k);
    }
    const remaining = Math.max(0, limit - bucket.count);
    res.setHeader('RateLimit-Limit', String(limit));
    res.setHeader('RateLimit-Remaining', String(remaining));
    if (bucket.count > limit) {
      const retryAfterSec = Math.ceil((bucket.resetAt - now) / 1000);
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({ ok: false, code: 'rate-limited', error: `too many requests — retry in ${retryAfterSec}s`, retryAfterSec });
    }
    next();
  };
  app.use('/api/resume/extract-file', rateLimit('resume-file', 60, 60_000));
  app.use('/api/resume/extract', rateLimit('resume-llm', 30, 60_000));
  const aiLimiter = rateLimit('ai', 60, 60_000);
  app.use('/api/ai/', (req, res, next) => {
    // provider-status is the lightweight health surface polled by the shell;
    // it must stay available so the degraded-state banner can recover.
    if (req.path === '/provider-status') return next();
    return aiLimiter(req, res, next);
  });
  app.use('/api/capabilities', rateLimit('capabilities', 60, 60_000));
  app.use('/api/hiring', rateLimit('hiring', 600, 60_000));
  // Scan fans out to external job-board apis from the server ip. In hosted
  // mode every tenant shares that ip — one account hammering scans gets the
  // box banned and breaks scan for everyone. 10/min is generous for honest
  // use (a scan takes seconds and users scan a handful of times per session).
  app.use('/api/jobs/scan', rateLimit('jobs-scan', 10, 60_000));
  app.use('/api/jobs/deep-check', rateLimit('jobs-deep-check', 10, 60_000));
  registerHiringRoutes(app);

  // Workflow resume/apply lanes touch durable journal rows written by older
  // builds. A malformed row or automation bug must produce structured JSON —
  // never an uncaught rejection that kills the whole API process.
  const workflowRoute = (label, handler) => async (req, res) => {
    try {
      await handler(req, res);
    } catch (err) {
      console.error(`[api] ${label} failed:`, err instanceof Error ? err.stack ?? err.message : err);
      if (!res.headersSent) {
        res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'workflow route failed' });
      }
    }
  };

  // ---- built-in interactive docs portal (markdown + handlebars + animated
  // step diagrams). Deep-links target the vite dev origin in development and
  // same-origin when the SPA is served by this backend (production/electron).
  {
    // deep-links target the vite dev server in development; when the backend
    // itself serves the built SPA (packaged electron, all-in-one containers)
    // the editor is same-origin. ORBIT_APP_ORIGIN overrides both.
    const spaBundled = process.versions.electron
      || fs.existsSync(path.join(__dirname, '..', 'dist', 'index.html'));
    const appOrigin = process.env.ORBIT_APP_ORIGIN ?? (spaBundled ? '' : 'http://localhost:5173');
    registerDocsRoutes(app, { appOrigin });
  }


  // self-hosted honesty: the managed queue is a hosted-service concept.
  // answering managed:false (instead of 404) is the difference between the
  // banner retiring after one probe and re-probing on every screen mount —
  // the 404 fallback stays for older backends.
  app.get('/api/queue/status', (req, res) => {
    res.json({ ok: true, managed: false, running: 0, waiting: 0, myPosition: null });
  });

  app.get('/api/health', async (req, res) => {
    const mem = process.memoryUsage();
    res.json({
      ok: true,
      service: 'resume-scan-api',
      timestamp: new Date().toISOString(),
      uptimeSec: Math.round(process.uptime()),
      store: await getStoreKind(),
      memory: { rssMB: Math.round(mem.rss / 1048576), heapMB: Math.round(mem.heapUsed / 1048576) },
    });
  });

  // Real-time event stream — the dashboard subscribes once and updates live.
  mountEventStream(app);

  // Browser copilot extension bridge — authenticated device pairing.
  mountExtensionBridge(app, {
    getActiveProfile: () => {
      const state = loadState();
      const activeTab = Array.isArray(state.profiles)
        ? state.profiles.find((t) => t?.id === state.activeProfileId) ?? state.profiles[0]
        : null;
      return activeTab?.profile && typeof activeTab.profile === 'object' ? activeTab.profile : state.profile ?? null;
    },
    // User-attested submissions from the copilot path. The human clicked submit
    // in their own browser and confirmed the outcome — that IS the verification
    // for this path, so the row is honest. persistApplication is hoisted.
    onConfirmSubmitted: ({ jobUrl, jobTitle, company, coverNote, matchScore, device, profile }) => {
      const job = {
        id: 'copilot-' + crypto.createHash('sha256').update(String(jobUrl || jobTitle)).digest('hex').slice(0, 12),
        title: jobTitle || 'Untitled role',
        company: company || 'Unknown',
        source: 'copilot-extension',
        url: jobUrl,
        matchScore: typeof matchScore === 'number' ? matchScore : null,
      };
      const state = loadState();
      const account = (state.accounts ?? []).find((a) => a?.status === 'connected') ?? state.accounts?.[0] ?? { id: 'copilot', label: device ?? 'copilot' };
      const application = persistApplication({
        job,
        profile: profile ?? {},
        accountId: account.id,
        accountLabel: account.label ?? account.id,
        mode: 'copilot',
        tailoredCoverNote: coverNote,
      });
      try { insertApplicationSync(application); } catch { /* non-fatal */ }
      return application;
    },
  });

  app.get('/api/state', (req, res) => {
    res.json(loadState());
  });

  // GDPR art. 20 data portability: everything the service holds about the
  // user, in one machine-readable download. state + durable activity events
  // are the complete personal-data inventory — extraction jobs are transient
  // memory, logs are not user-facing.
  app.get('/api/account/export', async (req, res) => {
    try {
      const state = loadState();
      let events = [];
      try {
        const { queryActivityEvents } = await import('./services/activityEvents.mjs');
        events = queryActivityEvents({ limit: 10000 });
      } catch { /* events table optional */ }
      const exportDoc = {
        exportedAt: new Date().toISOString(),
        format: 'resume-scan-data-export/v1',
        state,
        activityEvents: events,
      };
      res.setHeader('Content-Disposition', `attachment; filename="resume-scan-export-${new Date().toISOString().slice(0, 10)}.json"`);
      res.json(exportDoc);
    } catch (err) {
      res.status(500).json({ ok: false, error: String(err?.message ?? err) });
    }
  });

  app.put('/api/state', async (req, res) => {
    const body = req.body || {};
    if (typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({ ok: false, error: 'Body must be an object' });
    }
    const state = loadState();
    // activity-feed depth (#153): fingerprint the profile before the merge so
    // a genuine edit can write exactly one throttled feed entry — deduplicated
    // to one per edit session (30 min), never one per keystroke-save.
    const preWriteProfileSig = crypto.createHash('sha1').update(JSON.stringify({ p: state.profile ?? null, ps: state.profiles ?? null })).digest('hex');
    // Shape-check the whitelisted keys: the UI relies on these types (accounts
    // is mapped over, applications iterated), so a client bug or crafted write
    // storing a string where an array is expected corrupts the workspace until
    // reset. Reject the write honestly instead of persisting corruption.
    const shapes = {
      accounts: 'array', applications: 'array', profiles: 'array', outreach: 'array', interviewFeedback: 'array', scanJobs: 'array',
      profile: 'object-or-null', autoApplyConfig: 'object-or-null', activeProfileId: 'string-or-null',
    };
    for (const key of Object.keys(shapes)) {
      if (!(key in body)) continue;
      const value = body[key];
      const shape = shapes[key];
      const valid =
        (shape === 'array' && Array.isArray(value)) ||
        (shape === 'object-or-null' && (value === null || (typeof value === 'object' && !Array.isArray(value)))) ||
        (shape === 'string-or-null' && (value === null || typeof value === 'string'));
      if (!valid) {
        return res.status(400).json({ ok: false, code: 'invalid', error: `${key} has the wrong shape — write rejected, existing state untouched` });
      }
      // Element-level validation: a correctly-typed array of junk entries
      // (nulls, numbers, strings) passes the shape check but crashes the UI
      // the moment it maps over them — one bad write bricks the workspace
      // until reset. Entity collections must contain plain objects.
      if (shape === 'array' && valid && value.some((entry) => entry === null || typeof entry !== 'object' || Array.isArray(entry))) {
        return res.status(400).json({ ok: false, code: 'invalid', error: `${key} entries must be objects — write rejected, existing state untouched` });
      }
      // Scan jobs carry a contract the restore path trusts blindly on fresh
      // devices: every entry needs the identity fields the Market ui keys and
      // renders. Junk entries get dropped rather than bricking the restore.
      if (key === 'scanJobs' && shape === 'array' && valid) {
        const before = value.length;
        const cleaned = value.filter((entry) => typeof entry.id === 'string' && entry.id.length > 0 && typeof entry.title === 'string' && entry.title.length > 0);
        if (cleaned.length !== before) {
          if (cleaned.length === 0) {
            return res.status(400).json({ ok: false, code: 'invalid', error: 'scanJobs entries must carry string id and title — write rejected, existing state untouched' });
          }
          body[key] = cleaned;
        }
      }
    }
    // Range validation on numeric automation config: negative lane counts and
    // absurd caps are accepted by the JSON shape check but corrupt the
    // scheduler's math downstream. Clamp honestly within the product's
    // documented envelope rather than rejecting — the write still succeeds.
    if (body.autoApplyConfig && typeof body.autoApplyConfig === 'object' && !Array.isArray(body.autoApplyConfig)) {
      const cfg = body.autoApplyConfig;
      const clampInt = (v, lo, hi, fallback) => {
        const n = Number(v);
        if (!Number.isFinite(n)) return fallback;
        return Math.min(hi, Math.max(lo, Math.round(n)));
      };
      // hosted tenants run automation inside a 768 MB container: one chromium
      // lane costs 200–400 MB, so the desktop ceiling of 12 parallel lanes is
      // a guaranteed OOM crash loop in hosted mode. The hosted env flag drops
      // the ceiling to what the hardware can actually survive.
      const laneCeiling = process.env.RESUMESCAN_HOSTED === 'true' ? 2 : 12;
      if ('parallelJobs' in cfg) cfg.parallelJobs = clampInt(cfg.parallelJobs, 1, laneCeiling, process.env.RESUMESCAN_HOSTED === 'true' ? 1 : 2);
      if ('maxApplications' in cfg) cfg.maxApplications = clampInt(cfg.maxApplications, 1, 500, 25);
      if ('delayMs' in cfg) cfg.delayMs = clampInt(cfg.delayMs, 0, 60000, 2000);
      if ('minMatchScore' in cfg) cfg.minMatchScore = clampInt(cfg.minMatchScore, 0, 100, 0);
    }
    // multi-tab conflict detection, per key. writes already merge per key —
    // the silent-loss case is specifically two tabs writing the SAME key
    // against different reads. whole-state versioning would false-conflict
    // constantly (a background scanJobs mirror in one tab is not a reason to
    // reject a profile edit in another), so versions track each key
    // independently: a write conflicts only when a key it carries moved since
    // the client read it. clients echo their base versions; mismatch is an
    // honest 409 rather than silent destruction. writes without base versions
    // (legacy clients, probes, the scan mirror) are accepted as before —
    // detection is strictly opt-in and strictly better than silence.
    if (!state._keyVersions || typeof state._keyVersions !== 'object') state._keyVersions = {};
    const keyVersions = state._keyVersions;
    const writtenKeys = Object.keys(shapes).filter((k) => k in body);
    if (body._baseVersions && typeof body._baseVersions === 'object' && !Array.isArray(body._baseVersions)) {
      const stale = writtenKeys.filter((k) => {
        const base = body._baseVersions[k];
        const current = typeof keyVersions[k] === 'number' ? keyVersions[k] : 0;
        return typeof base === 'number' && base !== current;
      });
      if (stale.length > 0) {
        return res.status(409).json({
          ok: false, code: 'conflict',
          error: `${stale.join(', ')} changed in another tab or device since you loaded it — write rejected rather than silently overwriting; reload and retry`,
          staleKeys: stale,
        });
      }
    }
    for (const key of Object.keys(shapes)) {
      if (key in body) state[key] = body[key];
    }
    for (const key of writtenKeys) {
      keyVersions[key] = (typeof keyVersions[key] === 'number' ? keyVersions[key] : 0) + 1;
    }
    // Storage ceiling: state is persisted as one JSON document per tenant, and
    // in hosted mode every tenant shares the host disk — unbounded growth by a
    // single account (base64 blobs in profile fields, runaway application
    // lists) can fill the disk and corrupt every co-located tenant. 8 MB of
    // serialized state is far past any real job-search workflow.
    const serialized = JSON.stringify(state);
    if (serialized.length > 8 * 1024 * 1024) {
      return res.status(413).json({ ok: false, code: 'quota-exceeded', error: 'workspace storage is full (8 MB) — remove old applications or large attachments before saving more' });
    }
    const postWriteProfileSig = crypto.createHash('sha1').update(JSON.stringify({ p: state.profile ?? null, ps: state.profiles ?? null })).digest('hex');
    if (postWriteProfileSig !== preWriteProfileSig) {
      try {
        const { logActivityEvent } = await import('./services/activityEvents.mjs');
        logActivityEvent('profile_updated', { detail: 'profile edited', throttleMs: 30 * 60 * 1000 });
      } catch { /* feed logging must never break state writes */ }
    }
    saveState(state);
    res.json({ ok: true, state });
  });

  registerScanRoutes(app);
  registerRevalidateRoutes(app);

  function withHumanInputMemory(profile) {
    const state = loadState();
    const activeNamed = Array.isArray(state.profiles)
      ? state.profiles.find((p) => p?.id === (state.activeProfileId ?? state.profiles[0]?.id))
      : null;
    const memory = {
      ...(activeNamed?.humanInputMemory ?? {}),
      ...(state.profile?.humanInputMemory ?? {}),
      ...(profile?.humanInputMemory ?? {}),
    };
    return Object.keys(memory).length > 0 ? { ...(profile ?? {}), humanInputMemory: memory } : profile;
  }

  registerApplicationRoutes(app);


  const resourcesHandler = async (req, res) => {
    await initDbosEngine();
    const scheduler = getSchedulerStatus();
    const telemetry = getAutomationTelemetrySummary();
    const dbos = getDbosStatus();
    const engine = getStagehandEngineStatus();
    res.json({
      ...getSystemResources(),
      lowSpec: evaluateLowSpec(getSystemResources()),
      dbos,
      stagehand: getStagehandCapabilities(),
      stagehandStatus: {
        ...engine,
        lowConfidenceMappings: telemetry.lowConfidenceMappings,
        groundingViolations: Math.max(engine.groundingViolations, telemetry.lowConfidenceMappings),
        awaitingHumanInput: dbos.counts.awaitingHumanInput,
        deferredWorkflows: dbos.counts.deferredDailyCap,
      },
      applyScheduler: scheduler,
      automation: {
        perDomainMutex: scheduler.domains,
        queuedByDomainMutex: scheduler.queuedTotal,
        deferredCount: dbos.counts.deferredDailyCap,
        awaitingHumanInputCount: dbos.counts.awaitingHumanInput,
        lowConfidenceMappingCount: telemetry.lowConfidenceMappings,
        groundingViolations: Math.max(engine.groundingViolations, telemetry.lowConfidenceMappings),
      },
      telemetry,
    });
  };
  app.get('/api/system/resources', resourcesHandler);
  // Additive shorter alias for UI consumers.
  app.get('/api/resources', resourcesHandler);

  app.get('/api/ai/status', (req, res) => {
    res.json({
      formAi: getFormAiStatus(),
      stagehandStatus: getStagehandEngineStatus(),
      stagehand: getStagehandCapabilities(),
    });
  });

  registerConfigRoutes(app);

  // ---- 1-click Chrome extension download: zip the extension/ folder on demand ----
  app.get('/api/extension/download', async (req, res) => {
    try {
      const { default: archiver } = await import('archiver');
      const extDir = path.join(__dirname, '..', 'extension');
      if (!fs.existsSync(path.join(extDir, 'manifest.json'))) {
        return res.status(404).json({ ok: false, error: 'extension folder not found on this installation' });
      }
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="resume-scan-browser-extension.zip"');
      const archive = archiver('zip', { zlib: { level: 6 } });
      archive.on('error', (err) => {
        if (!res.headersSent) res.status(500).json({ ok: false, error: String(err?.message ?? err) });
      });
      archive.pipe(res);
      // Only the runtime artifacts a user needs to load unpacked — never dev/test debris.
      const INCLUDE = ['manifest.json', 'background.js', 'content.js', 'content.css', 'messaging.js', 'sidepanel.html', 'sidepanel.js', 'popup.html', 'popup.js', 'popup.css', 'icons'];
      for (const entry of INCLUDE) {
        const p = path.join(extDir, entry);
        if (!fs.existsSync(p)) continue;
        if (fs.statSync(p).isDirectory()) archive.directory(p, entry);
        else archive.file(p, { name: entry });
      }
      await archive.finalize();
    } catch (err) {
      if (!res.headersSent) res.status(500).json({ ok: false, error: String(err?.message ?? err) });
    }
  });

  // ---- Session-scoped MCP tool registry: standard JSON-RPC endpoint ----

  // ---- AI Editor resume copilot: model-agnostic tool-calling with deterministic offline router ----
  
  // ---- Document export — .hbs-compiled PDF (selectable text) + editable .docx ----
  // ---- declarative registries: subagents + role packs (hot-reloaded) ----




  registerCapabilityRoutes(app);

  registerExportRoutes(app);

  // ---- Honest live provider status for the AI Editor connection gate ----
  // connected = the app can genuinely call a model right now:
  //   local_model_server -> /health must actually answer
  //   cloud providers    -> api key present (no cheap probe; honest detail note)
  //   byo_hbs_paste      -> never connected: manual copy-paste has no live model
  app.get('/api/ai/provider-status', async (req, res) => {
    try {
      const provider = activeLlmProvider();
      let reachable = false;
      let detail = null;
      if (provider.id === 'byo_hbs_paste') {
        detail = 'Copy-paste mode is manual — there is no live model for AI Editor to call';
      } else if (provider.id === 'local_model_server') {
        if (!provider.baseUrl) {
          detail = 'no base_url configured for the local model server';
        } else {
          const probe = async (path) => {
            const controller = new AbortController();
            const t = setTimeout(() => controller.abort(), 2000);
            try {
              const r = await fetch(provider.baseUrl.replace(/\/$/, '') + path, { signal: controller.signal });
              clearTimeout(t);
              return r.ok;
            } catch {
              clearTimeout(t);
              return false;
            }
          };
          // different inference servers expose different readiness surfaces:
          // custom FastAPI -> /health, ollama -> /, generic openai-compatible -> /v1/models
          reachable = (await probe('/health')) || (await probe('/')) || (await probe('/v1/models'));
          if (!reachable) detail = 'unreachable at ' + provider.baseUrl + ' — is the model server running?';
        }
      } else {
        if (!provider.apiKey) {
          detail = 'missing API key for ' + provider.id;
        } else {
          reachable = true; // keys are static credentials; probing costs money per call
          detail = 'api key present (cloud reachability is verified on first real call)';
        }
      }
      const configured = provider.id !== 'byo_hbs_paste' && provider.configured;
      // service-managed detection for the hosted cloud's byo-key gate: in the
      // managed multi-tenant deployment the operator injects their own key as a
      // container env var, and the toml placeholder resolves to it. a tenant
      // connecting their own key writes a DIFFERENT value into the config file.
      // comparing resolved-vs-env never exposes the key — only the boolean —
      // but it is the only honest signal distinguishing 'tenant brought their
      // own groq key' from 'tenant rides the operator key while claiming byo'.
      const providerEnvKeys = { groq: 'GROQ_API_KEY', openai: 'OPENAI_API_KEY', anthropic: 'ANTHROPIC_API_KEY' };
      const envKeyName = providerEnvKeys[provider.id];
      const serviceManaged = Boolean(
        envKeyName && process.env[envKeyName] && provider.apiKey && provider.apiKey === process.env[envKeyName],
      );
      res.json({
        ok: true,
        providerId: provider.id,
        label: provider.label,
        model: provider.model,
        configured,
        reachable,
        connected: configured && reachable,
        serviceManaged,
        managedInference: process.env.RESUMESCAN_MANAGED_INFERENCE === 'true',
        detail,
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: String(err?.message ?? err) });
    }
  });

  registerSkillsRoutes(app);

  registerCopilotRoutes(app);

  // ---- async extraction jobs ----------------------------------------------
  // llm inference on shared hardware outruns the edge proxy's origin ceiling
  // (verified: cloudflare 524 at 125s on production). long extractions run as
  // jobs: the endpoint validates synchronously, returns a job id in seconds,
  // and the client polls — no proxy timeout can bite a request that already
  // answered. sync behavior stays for backward compatibility.
  // extraction machinery lives in server/extraction/jobs.mjs — imported below

  registerExtractionRoutes(app);

  app.get('/api/services/status', async (req, res) => {
    try {
    const { config } = loadPlatformConfig();
    const probe = async (url, timeoutMs = 2500) => {
      if (typeof url !== 'string' || !url) return { ok: false, status: 0, error: 'service url is not configured' };
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const r = await fetch(url, { signal: controller.signal });
        clearTimeout(t);
        return { ok: r.ok, status: r.status };
      } catch (err) {
        clearTimeout(t);
        return { ok: false, status: 0, error: String(err?.message ?? err).slice(0, 120) };
      }
    };
    const frontendUrl = process.env.RESUMESCAN_FRONTEND_URL || config.services.frontend_url;
    const backendUrl = process.env.RESUMESCAN_BACKEND_URL || config.services.backend_url;
    const modelServerUrl = process.env.RESUMESCAN_MODEL_SERVER_URL || config.services.model_server_url;
    const probeModelServer = async () => {
      if (typeof modelServerUrl !== 'string' || !modelServerUrl) return { ok: false, status: 0, error: 'model server url is not configured' };
      // Ollama has no /health route; /api/version is its lightweight health surface.
      const version = await probe(modelServerUrl.replace(/\/$/, '') + '/api/version');
      return version.ok ? version : probe(modelServerUrl.replace(/\/$/, '') + '/health');
    };
    const [modelServer, frontend] = await Promise.all([
      probeModelServer(),
      probe(frontendUrl),
    ]);
    const resources = getSystemResources();
    const lowSpec = evaluateLowSpec(resources);
    let modelServerPort = 8000;
    try { modelServerPort = Number(new URL(modelServerUrl).port) || 11434; } catch { /* invalid URL is reported by the probe */ }
    res.json({
      ok: true,
      services: [
        { id: 'frontend', label: 'Frontend (React + WASM)', url: frontendUrl, port: 5173, status: frontend.ok ? 'online' : 'offline', detail: frontend.error ?? null },
        { id: 'backend', label: 'Backend (API + KG + DBOS)', url: backendUrl, port: Number(process.env.PORT) || 4177, status: 'online', detail: 'self' },
        { id: 'model-server', label: 'Model Server (Ollama)', url: modelServerUrl, port: modelServerPort, status: modelServer.ok ? 'online' : 'offline', optional: true, detail: modelServer.error ?? null },
        { id: 'job-runner', label: 'Job Runner (Browser Workers)', url: null, port: null, status: config.services.job_runner_enabled ? 'online' : 'disabled', detail: 'in-process worker pool' },
      ],
      lowSpec,
      automation: config.automation,
      edition: config.platform.edition,
    });
    } catch (err) {
      if (!res.headersSent) res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'services probe failed' });
    }
  });

  app.post('/api/ai/form-mapper/warmup', async (req, res) => {
    try {
      const status = await warmupHfModel();
      res.json({ ok: status === 'ready', formAi: getFormAiStatus() });
    } catch (err) {
      res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'warmup failed' });
    }
  });

  app.post('/api/ai/form-mapper/analyze', async (req, res) => {
    const { html, fields, profile, job } = req.body || {};
    if (!html && !fields) {
      return res.status(400).json({ ok: false, error: 'Provide html or fields' });
    }
    setStagehandState('mapping_hf', { lastAction: 'semantic form field analysis', activeJob: job?.title ?? null });
    try {
      const result = await analyzeAndMapForm({ fields, html, profile: withHumanInputMemory(profile ?? {}), job });
      setStagehandState('idle', { lastAction: `mapped ${result.mappings.length} fields (${result.coveragePct}% coverage)` });
      res.json({ ok: true, ...result });
    } catch (err) {
      setStagehandState('idle', { lastAction: 'form analysis failed' });
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'analysis failed' });
    }
  });

  registerTempEmailRoutes(app);





  app.post('/api/e2e/run-suite', async (req, res) => {
    const { profile, tempEmailId, warmupHf, sandbox = true } = req.body || {};
    if (!profile || !profile.fullName) {
      return res.status(400).json({ ok: false, error: 'profile with fullName required' });
    }
    incrementRuns();
    setStagehandState('observing', { lastAction: 'E2E suite started', activeJob: 'ATS test portals' });
    try {
      const result = await runE2eSuite({
        profile,
        tempEmailId,
        warmupHf: Boolean(warmupHf),
        sandbox: sandbox !== false,
        dbosEngine: {
          startDurableApplyWorkflow,
          resumeWorkflowWithEmailOtp,
          persistApplication: (args) => persistApplication({ ...args, profile }),
        },
      });
      setStagehandState('idle', {
        lastAction: `E2E suite complete — ${result.summary.passed}/${result.summary.total} passed`,
      });
      res.json(result);
    } catch (err) {
      setStagehandState('idle', { lastAction: 'E2E suite errored' });
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'e2e failed' });
    }
  });



  app.get('/api/workflows', workflowRoute('list durable workflows', async (req, res) => {
    await initDbosEngine();
    res.json({ workflows: listDurableWorkflows(), dbos: getDbosStatus() });
  }));

  app.post('/api/workflows/:workflowId/update-contact', workflowRoute('rebind profile contact + resend OTP', async (req, res) => {
    await initDbosEngine();
    const { updateContactAndResendOtpAction } = await import('./workflows/dbosEngine.mjs');
    const result = await updateContactAndResendOtpAction(req.params.workflowId);
    if (result.error) return res.status(409).json({ ok: false, error: result.error });
    res.json({ ok: true, workflow: result.workflow });
  }));

  app.post('/api/workflows/clear', workflowRoute('archive finished/test workflows', async (req, res) => {
    await initDbosEngine();
    const scope = ['all', 'test', 'queued'].includes(req.body?.scope) ? req.body.scope : 'finished';
    const { archiveWorkflows } = await import('./workflows/dbosEngine.mjs');
    const result = archiveWorkflows(scope);
    res.json({ ok: true, ...result });
  }));

  app.get('/api/workflows/awaiting-input', workflowRoute('list workflows awaiting human input', async (req, res) => {
    await initDbosEngine();
    const workflows = listAwaitingHumanInputWorkflows();
    res.json({ ok: true, workflows, count: workflows.length });
  }));

  app.post('/api/workflows/:id/human-input', workflowRoute('resume workflow with human input', async (req, res) => {
    const answers = Array.isArray(req.body?.answers) ? req.body.answers : [];
    if (answers.length === 0) {
      return res.status(400).json({ ok: false, error: 'answers array required' });
    }
    // ONNX screening memory bank: persist answers the user opted to remember
    const saveToBank = req.body?.saveToMemoryBank !== false;
    if (saveToBank) {
      try {
        const { saveAnswer } = await import('./services/qaMemoryBank.mjs');
        for (const row of answers) {
          const question = String(row.label ?? row.question ?? '').trim();
          const answer = String(row.answer ?? '').trim();
          if (question && answer) await saveAnswer(question, answer);
        }
      } catch { /* memory bank persistence is best-effort — never block the resume */ }
    }
    const result = await resumeWorkflowWithHumanInput(req.params.id, {
      answers,
      persistApplication: (args) => persistApplication({ ...args, profile: withHumanInputMemory(args.profile ?? {}) }),
    });
    if (result.error) {
      const status = result.error === 'workflow_not_found' ? 404 : 400;
      return res.status(status).json({ ok: false, error: result.error, workflow: result.workflow });
    }
    res.json({ ok: true, workflow: result.workflow, application: result.application });
  }));


      registerVaultRoutes(app);
  registerAnalysisRoutes(app);
  registerCompanyRoutes(app);
  registerActivityRoutes(app);
  registerTestAtsRoutes(app);
  registerRegistryRoutes(app);
  registerPurgeRoutes(app);

  // Reset the screening Q&A memory bank entirely (career-track switch).
  app.post('/api/qa-memory/clear', async (req, res) => {
    try {
      // destructive action — same server-side confirmation token as the other
      // purge controls; a bare POST must never wipe saved answers
      if (req.body?.confirm !== 'PURGE') {
        return res.status(409).json({ ok: false, error: 'confirmation required — POST { confirm: "PURGE" } to proceed', requiresConfirmation: true });
      }
      const { clearMemory } = await import('./services/qaMemoryBank.mjs');
      const result = await clearMemory();
      emitEvent('QA_MEMORY_CLEARED', { purged: result.purged });
      res.json({ ok: true, purged: result.purged });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'clear failed' });
    }
  });

  // ---- Company directory (Top-companies targeting) ----



  // ---- Profile activity timeline ----

  // durable session-event feed — the audit trail behind the Activity tab

  registerQaMemoryRoutes(app);
  // NOTE: the unauthenticated /api/extension/field-map endpoint was removed.
  // Semantic field mapping for the extension goes through the token-paired
  // broker (server/extension/bridge.mjs) — prepare-fill + guided fill only.

  registerApplyRoutes(app);

  app.post('/api/workflows/:id/resolve-external', workflowRoute('resolve human-review workflow by user attestation', async (req, res) => {
    await initDbosEngine();
    const { resolveExternalWorkflow } = await import('./workflows/dbosEngine.mjs');
    const result = await resolveExternalWorkflow(req.params.id, {
      outcome: req.body?.outcome,
      persistApplicationFn: (args) => persistApplication(args),
    });
    if (result.error) {
      const status = result.error === 'workflow_not_found' ? 404 : 400;
      return res.status(status).json({ ok: false, error: result.error, workflow: result.workflow });
    }
    res.json({ ok: true, workflow: result.workflow });
  }));

  app.post('/api/workflows/apply', workflowRoute('start apply workflow', async (req, res) => {
    const { job, profile, account, mode, tailoredCoverNote, emailOtpGuard, formAnalysis, fields, html, humanInputAnswers } = req.body || {};
    if (!job || !job.id || !job.title) {
      return res.status(400).json({ ok: false, error: 'Missing or invalid job' });
    }
    if (!profile || !profile.fullName) {
      return res.status(400).json({ ok: false, error: 'Missing or invalid profile' });
    }
    try {
      const effectiveProfile = withHumanInputMemory(profile);
      const workflowId = newWorkflowId();
      const domain = extractAtsDomain(job.url, job.source);
      const admission = reserveDailySubmission(job, account ?? null);
      if (!admission.allowed) {
        const workflow = createDeferredWorkflow({
          workflowId,
          job,
          profile: effectiveProfile,
          account: account ?? null,
          mode: mode ?? 'smart-auto',
          scheduledFor: admission.scheduledFor,
        });
        return res.json({
          ok: true,
          workflow,
          application: null,
          scheduler: {
            admission: 'deferred_daily_cap',
            domain,
            scheduledFor: admission.scheduledFor,
            daily: getSchedulerStatus().daily,
          },
        });
      }

      const result = await runWithDomainMutex(
        { jobUrl: job.url, fallbackSource: job.source, workflowId, label: job.title },
        async () => startDurableApplyWorkflow({
          job,
          profile: effectiveProfile,
          account: account ?? null,
          mode: mode ?? 'smart-auto',
          tailoredCoverNote: tailoredCoverNote ?? '',
          emailOtpGuard: Boolean(emailOtpGuard),
          formAnalysis: formAnalysis ?? null,
          fields: fields ?? null,
          html: html ?? null,
          humanInputAnswers: humanInputAnswers ?? [],
          workflowId,
          persistApplication: (args) => persistApplication({ ...args, profile: effectiveProfile }),
        })
      );
      res.json({
        ok: true,
        workflow: result.workflow,
        application: result.application,
        scheduler: {
          admission: 'started',
          domain,
          daily: getSchedulerStatus().daily,
        },
      });
    } catch (err) {
      console.error('[api] workflow apply failed:', err instanceof Error ? err.stack ?? err.message : err);
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'workflow failed' });
    }
  }));

  app.post('/api/workflows/:workflowId/verify-email', workflowRoute('resume workflow with email OTP', async (req, res) => {
    const { otpCode, verifiedViaAccount } = req.body || {};
    const result = await resumeWorkflowWithEmailOtp(req.params.workflowId, {
      otpCode,
      verifiedViaAccount,
      persistApplication: (args) => persistApplication({ ...args, profile: { fullName: 'workflow-resume' } }),
    });
    if (result.error) {
      const status = result.error === 'workflow_not_found' ? 404 : 400;
      return res.status(status).json({ ok: false, error: result.error, workflow: result.workflow });
    }
    res.json({ ok: true, workflow: result.workflow, application: result.application });
  }));

  // Interactive OTP state machine: SUBMIT_CODE / RESEND_OTP / RESTART_STEP
  app.post('/api/workflows/:workflowId/otp-action', workflowRoute('interactive otp action', async (req, res) => {
    const { type, code } = req.body || {};
    const workflowId = req.params.workflowId;
    if (type === 'SUBMIT_CODE') {
      const result = await submitOtpCodeAction(workflowId, {
        code,
        persistApplication: (args) => persistApplication({ ...args, profile: { fullName: 'workflow-resume' } }),
      });
      if (result.error) {
        const status = result.error === 'workflow_not_found' ? 404 : 400;
        return res.status(status).json({ ok: false, error: result.error, workflow: result.workflow });
      }
      if (result.rejected) {
        return res.json({ ok: false, rejected: true, reason: result.reason, workflow: result.workflow });
      }
      return res.json({ ok: true, workflow: result.workflow, application: result.application });
    }
    if (type === 'RESEND_OTP') {
      const result = await resendOtpAction(workflowId);
      if (result.error) {
        const status = result.error === 'workflow_not_found' ? 404 : 400;
        return res.status(status).json({ ok: false, error: result.error, workflow: result.workflow });
      }
      return res.json({ ok: true, workflow: result.workflow, resendCount: result.resendCount });
    }
    if (type === 'RESTART_STEP') {
      const result = await restartOtpStepAction(workflowId);
      if (result.error) {
        const status = result.error === 'workflow_not_found' ? 404 : 400;
        return res.status(status).json({ ok: false, error: result.error, workflow: result.workflow });
      }
      return res.json({ ok: true, workflow: result.workflow });
    }
    return res.status(400).json({ ok: false, error: 'unknown action type — expected SUBMIT_CODE | RESEND_OTP | RESTART_STEP' });
  }));

  // Production desktop mode: serve the built frontend when dist/ exists so the
  // Electron shell can load http://127.0.0.1:4177 and every relative /api call
  // just works. Dev mode is untouched — vite serves the frontend with HMR.
  const distDir = path.join(__dirname, '..', 'dist');
  if (fs.existsSync(path.join(distDir, 'index.html')) && process.env.ORBIT_SERVE_STATIC !== '0') {
    // gzip compressible static responses — the production path (#162): without
    // this the 967KB app bundle ships raw. measured: 211KB gzipped. scoped to
    // non-api responses deliberately: api json is small, and compression
    // buffering breaks server-sent events (services/eventBus.mjs).
    app.use(compression({
      filter: (req, res) => !/^\/api(\/|$)/i.test(req.path) && compression.filter(req, res),
    }));
    app.use(express.static(distDir));
    // SPA fallback for non-API GETs — middleware form works across express versions
    app.use((req, res, next) => {
      if (req.method !== 'GET' || /^\/api(\/|$)/i.test(req.path)) return next();
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  // Unknown API routes answer as JSON — the SPA fallback above only handles
  // non-API GETs, so without this an unmatched /api/* request hits express's
  // default handler and the client receives HTML where the API contract
  // promises JSON everywhere.
  app.use('/api', (req, res) => {
    res.status(404).json({ ok: false, code: 'not-found', error: 'unknown api endpoint' });
  });

  // Body-parser failures are API responses too. In particular a hostile
  // oversized resume must receive machine-readable JSON, never Express's
  // default HTML error page.
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err?.type === 'entity.too.large') {
      return res.status(413).json({ ok: false, code: 'oversized', error: 'file too large — the upload ceiling is 12 MB of file bytes' });
    }
    if (err?.type === 'entity.parse.failed') {
      return res.status(400).json({ ok: false, code: 'invalid-json', error: 'request body is not valid JSON' });
    }
    console.error('[api] unhandled middleware error:', err instanceof Error ? err.message : err);
    res.status(500).json({ ok: false, error: 'internal server error' });
  });

  return app;
}

const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invokedDirectly) {
  const port = process.env.PORT || 4177;
  // Loopback-only by default: the API carries PII + vault plaintext, so it must
  // never answer LAN traffic. ORBIT_BIND_HOST overrides for managed deployments
  // that front it with real auth.
  const host = process.env.ORBIT_BIND_HOST || '127.0.0.1';
  const server = createApp().listen(port, host, () => {
    // address().port, not the env value: PORT=0 means ephemeral and the
    // assigned port is what test harnesses and operators need to know
    console.log(`[resume-scan-api] listening on http://${host}:${server.address().port}`);
  });
  // inventory cache warming: one employer per ten minutes, serially, so no
  // user ever scans cold into a throttled edge. pacing is the point — fleet
  // egress shares one ip and workday's edge throttles cumulatively; warming
  // must cost a fraction of what scanning ever did. disable with
  // ORBIT_CACHE_WARMING=off for constrained environments.
  if (process.env.ORBIT_CACHE_WARMING !== 'off') {
    const warm = async () => {
      try {
        const { warmInventoryCacheTick } = await import('./jobs/adapters.mjs');
        const r = await warmInventoryCacheTick();
        if (r.warmed) console.log(`[cache-warmer] ${r.company}: ${r.rows} rows cached (${r.remaining} remaining cold)`);
      } catch { /* warming is strictly opportunistic — never fatal */ }
    };
    // first tick after boot settles; then steady-state trickle
    setTimeout(() => { void warm(); }, 45000);
    setInterval(() => { void warm(); }, 10 * 60 * 1000).unref();
  }
  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`[resume-scan-api] ${signal} received; closing listener`);
    server.close(() => process.exit(0));
    // SSE/event-stream clients are intentionally long-lived. Give ordinary
    // requests a brief grace period, then close the remaining sockets so a
    // container stop does not rely on Docker's SIGKILL timeout.
    setTimeout(() => server.closeAllConnections?.(), 2000).unref();
    setTimeout(() => process.exit(0), 4000).unref();
  };
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));

  // Last-line containment: Express does not catch errors thrown inside async
  // route handlers — they surface as unhandled rejections, and node's default
  // is to kill the process. In hosted mode that turns any one crafted or
  // unlucky request into a full tenant outage (proven in production with a
  // malformed scan body). Route-level validation is the real fix and exists on
  // the hot paths; this net keeps the process alive for the paths that don't
  // have it yet, loudly, so the failure is one failed request — not downtime.
  process.on('unhandledRejection', (err) => {
    console.error('[api] CONTAINED unhandled rejection — a route threw outside its error handling:', err instanceof Error ? err.stack ?? err.message : err);
  });
}
