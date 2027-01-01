// moved verbatim from server/index.mjs — file-size decomposition (#160).
// pure move, zero behavior change.

import { activeLlmProvider } from '../config/platformConfig.mjs';
import { extractionJobs, sweepExtractionJobs, runLlmExtraction, adoptExtractionPromise, newExtractionJobId, startExtractionJob } from '../extraction/jobs.mjs';
import { extractionWindow } from '../extraction/window.mjs';
import { guardExtractedProfileFacts } from '../extraction/factGuard.mjs';
import { reconcileExperienceSpine, segmentExperienceSpine } from '../extraction/spine.mjs';

export function registerExtractionRoutes(app) {
app.get('/api/resume/extraction-job/:id', (req, res) => {
  sweepExtractionJobs();
  const job = extractionJobs.get(String(req.params.id));
  if (!job) return res.status(404).json({ ok: false, error: 'unknown or expired extraction job' });
  if (job.status === 'pending') return res.json({ ok: true, status: 'pending' });
  if (job.status === 'error') return res.json({ ok: false, status: 'error', error: job.error });
  return res.json({ ok: true, status: 'done', ...job.result });
});

// ---- POST /api/resume/extract — LLM-assisted structured resume extraction.
// Routes through the active provider (local qwen in Docker). Anti-fabrication:
// the model only structures the text it is given; schema validation + honest
// errors when inference is unavailable — never a silent deterministic fake
// presented as AI extraction.
app.post('/api/resume/extract', async (req, res) => {
  try {
    const text = String(req.body?.text ?? '').trim();
    if (!text || text.length < 80) return res.status(400).json({ ok: false, error: 'text required (paste raw resume text, min 80 chars)' });
    const provider = activeLlmProvider();
    if (!provider.configured || provider.id === 'byo_hbs_paste') {
      return res.status(503).json({ ok: false, error: 'no live AI provider connected — extraction requires the local model server or a cloud key' });
    }
    if (req.body?.async === true) {
      const jobId = startExtractionJob(text, 'text');
      return res.status(202).json({ ok: true, async: true, jobId });
    }
    // centralized: the sync path previously duplicated runLlmExtraction's
    // entire prompt/parse/retry/guard/spine chain inline — the injection fix
    // had to be applied in two places and the two paths already drifted
    // once. one implementation now.
    // sync deadline budget: two attempts can total 220s worst case, but
    // hosted tenants sit behind a proxy that kills connections ~125s —
    // the caller would see a bare timeout instead of a useful error.
    // race the extraction against a budget and answer honestly in time.
    const budgetMs = Math.max(5000, parseInt(process.env.SYNC_EXTRACT_BUDGET_MS ?? '100000', 10) || 100000);
    const inflight = runLlmExtraction(text);
    const outcome = await Promise.race([
      inflight.then((r) => ({ settled: true, result: r })),
      new Promise((resolve) => setTimeout(() => resolve({ settled: false }), budgetMs)),
    ]);
    if (!outcome.settled) {
      // adopt rather than abandon: the inference is already paid for
      // (cloud keys bill per call) — hand the caller a job over the SAME
      // in-flight promise instead of a dead 504 and a duplicate retry.
      sweepExtractionJobs();
      const id = newExtractionJobId();
      extractionJobs.set(id, { status: 'pending', createdAt: Date.now() });
      adoptExtractionPromise(id, inflight, {});
      return res.status(202).json({
        ok: true, async: true, jobId: id,
        note: 'extraction outgrew the synchronous time budget — poll the extraction-job endpoint for the result',
      });
    }
    const result = outcome.result;
    if (result.error) {
      return res.status(502).json({ ok: false, error: result.error });
    }
    res.json({
      ok: true, engine: 'llm', model: result.model, profile: result.profile, provenanceDropped: result.dropped,
      warnings: result.spineRescued ? ['role structure rebuilt deterministically — the model had merged distinct employers; review the experience section'] : [],
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: String(err?.message ?? err) });
  }
});

// ---- file-bytes extraction: PDF/DOCX/PNG/JPG/WEBP in, honest text + LLM
// profile out. Extension, automation and onboarding all share this path;
// adversarial input (renamed exe, 0-byte, truncated, oversized, encrypted)
// gets an honest typed error, never a silent empty profile. ----
app.post('/api/resume/extract-text', async (req, res) => {
  try {
    const fileName = String(req.body?.fileName ?? 'upload').slice(0, 200);
    const base64 = String(req.body?.base64 ?? '');
    if (req.body?.base64 == null) return res.status(400).json({ ok: false, error: 'base64 file bytes required' });
    let bytes;
    try { bytes = Buffer.from(base64, 'base64'); } catch {
      return res.status(400).json({ ok: false, error: 'invalid base64 payload' });
    }
    const { extractTextFromFile } = await import('../services/resumeFileExtractor.mjs');
    const extraction = await extractTextFromFile({ fileName, bytes });
    if (!extraction.ok) {
      return res.status(422).json({ ok: false, ...extraction, text: undefined });
    }
    return res.json({
      ok: true, type: extraction.type, engine: extraction.engine,
      textLength: extraction.text.length, injectionMarkers: extraction.injectionMarkers,
      ocrConfidence: extraction.ocrConfidence, warnings: extraction.warnings ?? [],
      text: extraction.text.slice(0, 20000),
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: String(err?.message ?? err) });
  }
});

app.post('/api/resume/extract-file', async (req, res) => {
  try {
    const fileName = String(req.body?.fileName ?? 'upload').slice(0, 200);
    const base64 = String(req.body?.base64 ?? '');
    if (req.body?.base64 == null) return res.status(400).json({ ok: false, error: 'base64 file bytes required' });
    let bytes;
    try { bytes = Buffer.from(base64, 'base64'); } catch {
      return res.status(400).json({ ok: false, error: 'invalid base64 payload' });
    }
    // zero-byte files decode to an empty buffer — that is extractor input, not a bad request
    const { extractTextFromFile } = await import('../services/resumeFileExtractor.mjs');
    const extraction = await extractTextFromFile({ fileName, bytes });
    if (!extraction.ok) {
      return res.status(422).json({ ok: false, ...extraction, text: undefined });
    }

    // text-only mode: callers may want raw extraction without LLM inference
    if (req.body?.textOnly) {
      return res.json({
        ok: true, type: extraction.type, engine: extraction.engine,
        textLength: extraction.text.length, injectionMarkers: extraction.injectionMarkers,
        ocrConfidence: extraction.ocrConfidence, warnings: extraction.warnings ?? [],
        text: extraction.text.slice(0, 20000),
      });
    }

    const provider = activeLlmProvider();
    if (!provider.configured || provider.id === 'byo_hbs_paste') {
      return res.status(503).json({ ok: false, error: 'no live AI provider connected — extraction requires the local model server or a cloud key' });
    }
    if (req.body?.async === true) {
      const jobId = startExtractionJob(extraction, 'file');
      return res.status(202).json({ ok: true, async: true, jobId });
    }
    const { chatCompletion } = await import('../ai/llmClient.mjs');
    // the LLM only ever sees the injection-stripped variant
    const completion = await chatCompletion([
      { role: 'system', content: 'You are a resume parser. Extract structured data from the resume text. Respond with JSON only: {"fullName":"","headline":"","email":"","phone":"","location":"","linkedInUrl":"","summary":"","skills":["..."],"experience":[{"role":"","company":"","duration":"","highlights":["..."]}],"education":""}. No commentary.' },
      { role: 'user', content: extractionWindow(extraction.llmSafeText) },
    ], { jsonMode: true, maxTokens: 3500, timeoutMs: 110000, temperature: 0 });
    if (!completion.ok) {
      return res.status(502).json({ ok: false, error: 'model inference failed: ' + String(completion.error ?? '').slice(0, 120) });
    }
    let parsed = null;
    try {
      const cleaned = completion.content.replace(/```(?:json)?/g, '').trim();
      const s = cleaned.indexOf('{'); const e2 = cleaned.lastIndexOf('}');
      parsed = JSON.parse(s >= 0 && e2 > s ? cleaned.slice(0, e2 + 1) : cleaned);
    } catch { parsed = null; }
    if (!parsed || typeof parsed !== 'object') {
      return res.status(502).json({ ok: false, error: 'model returned invalid JSON — try again or shorten the input' });
    }
    // name decontamination at write-time: small models merge the resume header
    // block ('Badru Prasanth | Principal Enterprise Architect | Cloud & AI')
    // into fullName wholesale — production-validated on the owner's own import,
    // and it RE-POLLUTES on every re-extraction, which is why downstream
    // sanitizers alone can't hold the line. strip headline fragments and
    // trailing headline-vocabulary tokens; never strips below two tokens,
    // never invents — only subtracts.
    const decontaminateName = (rawName, rawHeadline) => {
      let name = String(rawName ?? '').replace(/\s+/g, ' ').trim();
      const headline = String(rawHeadline ?? '');
      if (!name || !headline) return name;
      const headTokens = headline.toLowerCase().split(/[|—–\/,·]+/).map((s) => s.trim()).filter(Boolean);
      for (const frag of headTokens) {
        const esc = frag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        name = name.replace(new RegExp('\\s*\\b' + esc + '\\b\\s*', 'gi'), ' ').replace(/\s+/g, ' ').trim();
      }
      const headWords = new Set(headline.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1));
      if (headWords.size > 0) {
        const tokens = name.split(' ');
        while (tokens.length > 2 && headWords.has(tokens[tokens.length - 1].toLowerCase().replace(/[^a-z0-9]/g, ''))) {
          tokens.pop();
        }
        name = tokens.join(' ');
      }
      return name;
    };
    // identity-artifact rejection: when extraction loses the header entirely
    // it sometimes promotes the nearest line — a date range or location —
    // into the NAME slot (production: 'Present Bengaluru' as fullName, and
    // cover notes opening 'I'm Present Bengaluru'). a name containing a
    // year, the word 'present', or a date-range shape is never a name;
    // blank is honest — the user types their name once in onboarding —
    // while a wrong name corrupts every cover note silently.
    const looksLikeArtifact = (name) => {
      const n = String(name ?? '').trim();
      if (!n) return false;
      if (/\b(19|20)\d{2}\b/.test(n)) return true;
      if (/\bpresent\b/i.test(n)) return true;
      if (/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/i.test(n) && /\d/.test(n)) return true;
      if (/[–—-]\s*(present|current)/i.test(n)) return true;
      return false;
    };
    const str = (v) => String(v ?? '');
    const profile = {
      fullName: (() => {
        const cleaned = decontaminateName(parsed.fullName, parsed.headline);
        return looksLikeArtifact(cleaned) ? '' : cleaned;
      })(), headline: str(parsed.headline), email: str(parsed.email),
      phone: str(parsed.phone), location: str(parsed.location), linkedInUrl: str(parsed.linkedInUrl),
      summary: str(parsed.summary),
      skills: Array.isArray(parsed.skills) ? parsed.skills.map(String).filter(Boolean).slice(0, 40) : [],
      experience: (Array.isArray(parsed.experience) ? parsed.experience : []).slice(0, 12).map((e) => ({
        role: str(e?.role), company: str(e?.company), duration: str(e?.duration),
        highlights: Array.isArray(e?.highlights) ? e.highlights.map(String).filter(Boolean).slice(0, 10) : [],
      })),
      education: str(parsed.education),
    };
    const guarded = guardExtractedProfileFacts(profile, extractionWindow(extraction.llmSafeText));
    // merge-detection: small models collapse distinct employers into one
    // experience entry (production-validated on real two-column resumes —
    // two roles became a single merged entry with an empty company). count
    // date-range anchors in the source text; when they materially exceed
    // the parsed role count, warn honestly so the ui can ask the user to
    // review rather than trusting a silently-merged career history.
    const warnings = [...(extraction.warnings ?? [])];
    const reconciled = reconcileExperienceSpine(guarded.profile, extractionWindow(extraction.llmSafeText));
    guarded.profile.experience = reconciled.experience;
    if (reconciled.rescued) {
      warnings.push('role structure rebuilt deterministically — the model had merged distinct employers; review the experience section');
    } else {
      const dateAnchors = (extraction.llmSafeText.match(/(?:\d{1,2}[\/\.])?\b(19|20)\d{2}\s*[-–—]\s*(?:\w{3,4}\.?\s+|\d{1,2}[\/\.])?((19|20)\d{2}|present|current|now)\b/gi) ?? []).length;
      const parsedRoles = guarded.profile.experience.filter((e) => e.role || e.company).length;
      if (dateAnchors >= 2 && parsedRoles < dateAnchors) {
        warnings.push(`possible role merge: the resume text shows ${dateAnchors} date ranges but only ${parsedRoles} role(s) were extracted — review the experience section before relying on it`);
      }
    }
    res.json({
      ok: true, engine: extraction.engine ?? extraction.type, model: provider.model,
      type: extraction.type, injectionMarkers: extraction.injectionMarkers, profile: guarded.profile,
      ocrConfidence: extraction.ocrConfidence, warnings,
      provenanceDropped: guarded.dropped,
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: String(err?.message ?? err) });
  }
});
}
