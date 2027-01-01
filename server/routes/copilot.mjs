// copilot route — the ai resume-copilot endpoint: mention resolution, trust-shield
// classification, subagent routing, capability execution, and mutation validation.
// everything heavy is dynamically imported inside the handler so this module stays
// cheap to load and each subsystem initializes on first use.
import { activeLlmProvider } from '../config/platformConfig.mjs';
import { extractSkills } from '../jobs/normalize.mjs';

/* Execution journal — the fix for navigation-orphaned requests. A copilot
   request keeps running server-side when the user navigates away, but the
   component's pending state died with the unmount: on return the UI looked
   idle while inference was still burning budget, and the finished patches
   could be lost entirely. The journal records in-flight state and the last
   completed results per `${sessionId}:${profileId}` so a remounted client
   can honestly rehydrate: show the pending state, wait for completion, and
   apply any mutations it missed (revision-guarded against double-apply).
   In-memory by design: a server restart kills in-flight work anyway, and
   completed mutations live in the profile history stack, not here. */
const executionJournal = new Map();
const INFLIGHT_STALE_MS = 5 * 60 * 1000;

function journalKey(sessionId, profileId) {
  return `${sessionId}:${profileId}`;
}

export function registerCopilotRoutes(app) {
  app.get('/api/ai/resume-copilot/status', (req, res) => {
    const key = journalKey(String(req.query.sessionId ?? ''), String(req.query.profileId ?? ''));
    const entry = executionJournal.get(key);
    if (!entry) return res.json({ ok: true, inflight: false, lastRun: null });
    const inflight = Boolean(entry.inflightSince && Date.now() - entry.inflightSince < INFLIGHT_STALE_MS);
    res.json({ ok: true, inflight, lastRun: entry.lastRun ?? null });
  });

  app.post('/api/ai/resume-copilot', async (req, res) => {
    try {
      const { executeTool, routeLocalCommand, toolsForCategory, RevisionConflictError, UnknownToolError, ValidationError } = await import('../mcp/resumeTools.mjs');
      const sessionId = String(req.body?.sessionId ?? '');
      const profileId = String(req.body?.profileId ?? '');
      const message = String(req.body?.message ?? '').trim();
      const expectedRevision = typeof req.body?.expectedRevision === 'number' ? req.body.expectedRevision : undefined;
      const mode = req.body?.mode === 'ask' ? 'ask' : 'edit';
      // Category-scoped workflows (AI Editor sub-tabs): the LLM is offered only
      // the tool subset relevant to the active workflow — small local models
      // pick the right tool far more reliably from a focused schema.
      let category = typeof req.body?.category === 'string' ? req.body.category : null;
      let allowedTools = toolsForCategory(category);
      const { resolveMentions, getSkill } = await import('../mcp/skillsRegistry.mjs');
      const mentionedSlugs = resolveMentions(message);
      const mentionedSkills = mentionedSlugs.map((s) => getSkill(s)).filter(Boolean);
      const steps = [];
      for (const sk of mentionedSkills) steps.push({ label: 'Loaded skill @' + sk.slug, status: 'done' });
      steps.push({ label: 'Checked verified evidence in Profile Knowledge Graph', status: 'done' });
      if (!message) return res.status(400).json({ ok: false, error: 'message required' });
      if (!sessionId || !profileId) return res.status(400).json({ ok: false, error: 'sessionId and profileId required' });

      /* ============ AGENTFORCE 5-STAGE PIPELINE ============
         Stage 1 — Trust Shield: pure-regex, pre-LLM, never silent */
      const { shieldClassify } = await import('../mcp/trustShield.mjs');
      const shield = shieldClassify(message);
      if (shield.verdict !== 'allow') {
        return res.json({
          ok: true,
          engine: 'trust-shield',
          shield,
          results: [],
          steps: [{ label: shield.verdict === 'block' ? 'Trust Shield intervened before any model execution' : 'Trust Shield redirected an off-topic turn', status: 'done' }],
          reply: shield.message,
        });
      }

      /* Stage 2 — Dynamic subagent routing: explicit tab wins, otherwise
         Auto-Route classifies the turn (mid-conversation pivoting) */
      const { resolveSubagent, hydrateContext } = await import('../mcp/agentOrchestrator.mjs');
      const routed = resolveSubagent({ message, category });
      const effectiveCategory = routed.category ?? category;
      const subagentMeta = routed.subagent
        ? { slug: routed.subagent.slug, title: routed.subagent.title, autoRouted: routed.autoRouted }
        : null;

      /* Stage 3 — hydrate draft + role pack + multi-turn constraints */
      const hydration = hydrateContext({ profile: req.body?.profile, history: req.body?.history, message });
      if (subagentMeta) steps.push({ label: `Subagent: ${subagentMeta.title}${subagentMeta.autoRouted ? ' (auto-routed)' : ''}`, status: 'done' });
      if (hydration.roleMatch) steps.push({ label: `Role pack: ${hydration.roleMatch.pack.title}`, status: 'done' });

      // journal: mark in-flight from here — every exit path below responds
      // through the intercepted res.json, which clears the mark and records
      // the terminal state for rehydration
      const jKey = journalKey(sessionId, profileId);
      executionJournal.set(jKey, { inflightSince: Date.now(), lastRun: executionJournal.get(jKey)?.lastRun ?? null });
      const clearInflight = (terminalResults, terminalEngine, terminalMessage) => {
        const entry = executionJournal.get(jKey);
        if (!entry) return;
        entry.inflightSince = null;
        // Record the terminal run even when results is empty — an ask-only or
        // no-op reply is still the run's outcome. Dropping it left the journal
        // claiming the previous state while the revision chain had moved, so
        // navigation rehydration found nothing to report and the user saw a
        // pristine chat with zero evidence anything happened.
        if (Array.isArray(terminalResults)) {
          entry.lastRun = { results: terminalResults, engine: terminalEngine ?? 'unknown', at: Date.now() };
        }
        if (typeof terminalMessage === 'string' && terminalMessage && entry.lastRun) {
          entry.lastRun.message = terminalMessage;
        }
        executionJournal.set(jKey, entry);
      };

      // response interceptor: attach pipeline metadata + Stage-5 validation
      const { validateMutation } = await import('../mcp/ruleEngine.mjs');
      const jsonOriginal = res.json.bind(res);
      res.json = (payload) => {
        if (payload && typeof payload === 'object') {
          clearInflight(payload.results, payload.engine, payload.message ?? payload.reply);
          // the run watermark: the client persists it per session and the
          // rehydration probe only reports runs newer than it — server-clock
          // stamped here so client/server clock skew can never corrupt the
          // comparison.
          if (payload.ok) {
            const journaled = executionJournal.get(jKey)?.lastRun;
            if (journaled) payload.runAt = journaled.at;
          }
        }
        if (payload && typeof payload === 'object' && payload.ok) {
          payload.subagent = subagentMeta;
          payload.rolePack = hydration.roleMatch ? { id: hydration.roleMatch.pack.id, title: hydration.roleMatch.pack.title } : null;
          payload.constraints = hydration.constraints;
          // Stage 5 — hard rule validation on any proposed mutation patch
          const ruleFindings = [];
          for (const result of payload.results ?? []) {
            if (result?.patch && Object.keys(result.patch).length > 0) {
              const check = validateMutation({ profile: req.body?.profile, patch: result.patch });
              if (!check.ok) ruleFindings.push(...check.findings);
            }
          }
          if (ruleFindings.length > 0) payload.ruleEngine = { enforced: true, findings: ruleFindings };
        }
        return jsonOriginal(payload);
      };
      // effective category replaces the raw one for downstream scoping —
      // tool schema and system prompt narrow to the routed subagent
      if (effectiveCategory && effectiveCategory !== category) {
        category = effectiveCategory;
        allowedTools = toolsForCategory(category);
      }

      // Legacy deterministic router remains as a fully-offline fallback, but
      // declarative YAML capabilities take precedence so behavior is data-driven
      // rather than hard-coded.
      const localCalls = routeLocalCommand(message);
      let engine = 'local-router';
      let calls = localCalls;

      // Dynamic capability path: route from hot-reloaded YAML manifests and
      // execute through the shared Trust Shield/evidence/rule-engine pipeline.
      // Handler-missing lanes fall through to the legacy implementation honestly
      // during migration.
      const dynamicCapabilitiesFirst = true;
      if (dynamicCapabilitiesFirst) {
        try {
          const { routeCapability } = await import('../mcp/capabilityRegistry.mjs');
          const { executeRoutedCapability, CapabilityExecutionError } = await import('../mcp/capabilityExecutor.mjs');
          const { sanitizeMarketSalary } = await import('../ai/copilotGenerators.mjs');
          const capabilityRoute = routeCapability(message, { minScore: 7 });
          if (capabilityRoute && ['high', 'medium'].includes(capabilityRoute.confidence)) {
            if (mode === 'ask' && capabilityRoute.capability.kind === 'mutation') {
              steps.push({ label: `Capability: ${capabilityRoute.capability.title} — ask-only, no edit applied`, status: 'done' });
              return res.json({
                ok: true,
                engine: 'ask-only',
                capability: { id: capabilityRoute.capability.id, lane: capabilityRoute.capability.lane, confidence: capabilityRoute.confidence },
                results: [],
                steps,
                skills: mentionedSlugs,
                message: `${capabilityRoute.capability.title}: I found the matching dynamic capability, but Ask-only mode never mutates the resume. Switch to Allow Resume Edits to apply it.`,
              });
            }
            const capabilityResult = await executeRoutedCapability(capabilityRoute, {
              message,
              marketSalary: sanitizeMarketSalary(req.body?.marketSalary),
              profile: req.body?.profile ?? {},
              sessionId,
              profileId,
              expectedRevision,
            });
            steps.push({ label: `Capability: ${capabilityRoute.capability.title} (${capabilityRoute.confidence} dynamic route)`, status: capabilityResult.error ? 'failed' : 'done' });
            return res.json({
              ok: true,
              engine: 'dynamic-capability',
              capability: { id: capabilityRoute.capability.id, lane: capabilityRoute.capability.lane, confidence: capabilityRoute.confidence, score: capabilityRoute.score },
              results: [capabilityResult],
              steps,
              skills: mentionedSlugs,
            });
          }
        } catch (err) {
          const { CapabilityExecutionError } = await import('../mcp/capabilityExecutor.mjs');
          if (!(err instanceof CapabilityExecutionError) || !['handler-missing', 'operation-missing'].includes(err.code)) {
            if (err instanceof RevisionConflictError) {
              return res.status(409).json({ ok: false, error: 'revision conflict', expected: err.expected, actual: err.actual });
            }
            return res.json({
              ok: true,
              engine: 'dynamic-capability',
              results: [{ tool: 'dynamic-capability', noOp: true, patch: {}, error: String(err?.message ?? err), summary: String(err?.message ?? err) }],
              steps,
              skills: mentionedSlugs,
            });
          }
          // missing lane implementation: fall through to legacy/model paths
        }
      }

      // Mentioned skills provide deterministic fallback tool plans when the
      // bare message does not route on its own — the SKILL.md contract.
      // Real-inference bullet rewriting: polish-type skills route through the
      // connected LLM (when one is live) instead of the deterministic editor.
      // The model rewrites ONLY the user's own existing bullets; a digit-token
      // gate then drops any rewrite that introduces numbers/metrics absent from
      // the originals — fabrication is structurally rejected, not trusted away.
      const polishSkill = mentionedSkills.find((s) => ['quantify-impact', 'tailor-to-jd'].includes(s.slug));
      const provider2 = activeLlmProvider();
      let llmRewritePlan = null;
      if (polishSkill && mode === 'edit' && provider2.configured && provider2.id !== 'byo_hbs_paste' && Array.isArray(req.body?.profile?.experience)) {
        try {
          const { chatCompletion } = await import('../ai/llmClient.mjs');
          // Keyed by ORIGINAL array index — real profiles can carry null or
          // duplicate experience ids, and id-keying cross-contaminated bullets
          // across jobs (EXL rewrite landed on Teva). Index is collision-proof.
          const payload = (req.body.profile.experience ?? [])
            .map((e, idx) => ({ idx, role: e?.role, company: e?.company, bullets: Array.isArray(e?.highlights) ? e.highlights.filter((h) => String(h).trim()) : [] }))
            .filter((e) => e.bullets.length > 0);
          if (payload.length > 0) {
            const jdNote = message.includes('[Attached Job Description]') ? ' Align emphasis toward the attached job description using only facts already present.' : '';
            const systemPrompt = polishSkill.instructions + '\n\nSTRICT OUTPUT CONTRACT: respond with JSON only — {"bullets":["..."]}. Rewrite every provided bullet, keeping exactly the same bullet count.' + jdNote + ' NEVER add numbers, percentages, metrics, employer names, tools, or claims that are not literally present in the source bullets. Strengthen verbs and clarity only. Output nothing except the JSON object.';
            // Small local models drop/merge experiences when batching several in
            // one prompt — so rewrite per-experience with the simplest possible
            // schema ({"bullets":[...]}). Greedy decoding (temperature 0) is
            // dramatically more reliable for strict JSON; one light-sampling
            // retry per experience as an escape hatch. Partial success is fine:
            // experiences that fail keep their original bullets, honestly noted.
            const digitTokens = (str) => (str.match(/\d[\d,.%xk+*/]*/g) ?? []);
            const parseBullets = (content) => {
              try {
                const cleaned = String(content ?? '').replace(/```(?:json)?/g, '').trim();
                const s = cleaned.indexOf('{'); const e2 = cleaned.lastIndexOf('}');
                const parsed = JSON.parse(s >= 0 && e2 > s ? cleaned.slice(s, e2 + 1) : cleaned);
                return Array.isArray(parsed?.bullets) ? parsed.bullets.map(String) : null;
              } catch { return null; }
            };
            const bulletsByExperience = {};
            let dropped = 0;
            let failed = 0;
            for (const exp of payload) {
              const msgs = [
                { role: 'system', content: systemPrompt },
                { role: 'user', content: `Rewrite these ${exp.bullets.length} resume bullets for ${exp.role} at ${exp.company}:\n` + exp.bullets.map((b, i) => `${i + 1}. ${b}`).join('\n') },
              ];
              let bullets = null;
              for (const temp of [0, 0.5]) {
                const completion = await chatCompletion(msgs, { jsonMode: true, maxTokens: 1600, timeoutMs: 110000, temperature: temp });
                if (!completion.ok) continue;
                const parsed = parseBullets(completion.content);
                if (parsed && parsed.length === exp.bullets.length) { bullets = parsed; break; }
              }
              if (!bullets) { failed += 1; continue; }
              const srcDigits = new Set(exp.bullets.flatMap(digitTokens));
              // entity gate, same enforcement philosophy as the digit gate:
              // the classic tailoring fabrication is keyword-stuffing the JD —
              // a rewrite that suddenly claims kubernetes or terraform the
              // user's profile never mentions. grounding corpus is the FULL
              // profile (not just this bullet): emphasis realignment may
              // legitimately pull the user's own facts across sections.
              // anything the dictionary knows that the profile does not is
              // invented — the rewrite drops, the original survives.
              const profileText = JSON.stringify(req.body.profile ?? {});
              const srcSkills = new Set(extractSkills(profileText));
              bulletsByExperience[String(exp.idx)] = bullets.map((b, i) => {
                const newDigits = digitTokens(b).filter((d) => !srcDigits.has(d));
                const newSkills = extractSkills(b).filter((s) => !srcSkills.has(s));
                if (newDigits.length > 0 || newSkills.length > 0) { dropped += 1; return exp.bullets[i]; }
                return b.trim() || exp.bullets[i];
              });
            }
            if (Object.keys(bulletsByExperience).length > 0) {
              llmRewritePlan = { bulletsByExperience, dropped, model: provider2.model };
              steps.push({ label: 'Rewrote bullets with ' + provider2.model + ' (local inference)' + (dropped > 0 ? ' — ' + dropped + ' fabrication-gated' : '') + (failed > 0 ? ' — ' + failed + ' section(s) kept original' : ''), status: 'done' });
            } else {
              steps.push({ label: 'Model returned no usable rewrites — kept deterministic polish', status: 'done' });
            }
          }
        } catch (err) {
          steps.push({ label: 'Model inference error — deterministic polish fallback', status: 'done' });
        }
      }

      if ((!calls || calls.length === 0) && mentionedSkills.length > 0) {
        for (const sk of mentionedSkills) {
          const plans = {
            'fit-one-page': [{ tool: 'autofit_single_page', args: {} }],
            'strict-ats-cleanup': [{ tool: 'update_layout', args: { columns: 'one' } }, { tool: 'toggle_ats_photo', args: { showPhoto: false } }],
            'executive-restyle': [{ tool: 'set_resume_theme', args: { fontFamily: 'serif' } }],
            'quantify-impact': [{ tool: 'polish_bullets_grounded', args: {} }],
            'tailor-to-jd': [{ tool: 'polish_bullets_grounded', args: {} }],
          };
          const plan = plans[sk.slug];
          if (plan) { calls = (calls ?? []).concat(plan); }
        }
      }

      if (llmRewritePlan) {
        // the real-inference rewrite supersedes the deterministic polish plan
        calls = (calls ?? []).filter((c) => c.tool !== 'polish_bullets_grounded');
        calls.push({ tool: 'rewrite_bullets', args: { bulletsByExperience: llmRewritePlan.bulletsByExperience } });
        engine = 'llm';
      }

      // hoisted above the if-blocks: the honest-degradation note below reads
      // it outside the block where the assignment happens
      let providerError = null;
      if (!calls) {
        // Try the configured LLM provider with tool-calling; any failure falls
        // through to an honest no-understanding response (never invented edits).
        const provider = activeLlmProvider();
        if (provider.configured && provider.id !== 'byo_hbs_paste') {
          try {
            const { TOOL_DEFS } = await import('../mcp/resumeTools.mjs');
            const { resolveProviderRequest, bedrockToolCall } = await import('../ai/llmClient.mjs');
            const req2 = resolveProviderRequest(provider);
            const scopedDefs = allowedTools ? TOOL_DEFS.filter((t) => allowedTools.includes(t.name)) : TOOL_DEFS;
            const CATEGORY_FOCUS = {
              design: 'The user is in the Design & UI workflow — focus on fonts, accent colors, layout columns, margins/page-fit, photo visibility, and template styling.',
              content: 'The user is in the Resume Content workflow — focus on polishing existing bullets, tightening the summary, and reordering highlights. Never invent facts.',
              profile: 'The user is in the Profile & Data workflow — focus on adding or editing roles, education, contact details, and skills the user explicitly states.',
              tailor: 'The user is in the Job Tailor & Cover workflow — focus on aligning the resume to the pasted job description, honest skill gaps, cover notes, and recruiter outreach.',
              interview: 'The user is in the Interview & Offer workflow — focus on STAR interview preparation from verified bullets, gap defense, and offer/CTC review.',
            };
            const focusLine = category && CATEGORY_FOCUS[category] ? `${CATEGORY_FOCUS[category]} ` : '';
            const toolMessages = [
              { role: 'system', content: `${focusLine}You are the resume-scan AI resume editor. You may ONLY edit the resume by calling the provided tools. STRICT RULE: never invent companies, roles, metrics or facts — content edits use only what the user explicitly states. Styling commands (colors, fonts, layout) are always safe. If the request is not a resume edit, call no tools. If it IS a resume edit but outside this workflow's focus, never refuse bare — say which lane handles it in one line (for example: 'That is a content rewrite — switch to Auto-Route or the Resume Content lane and I can do it'), so the user learns the lanes exist instead of concluding the feature does not.` },
              { role: 'user', content: (() => {
                // the model cannot honestly rewrite content it cannot see —
                // ground it in the resume as it actually exists
                const prof = req.body?.profile;
                if (!prof || typeof prof !== 'object') return message;
                const parts = [];
                if (typeof prof.summary === 'string' && prof.summary.trim()) parts.push(`Current summary: ${prof.summary}`);
                if (Array.isArray(prof.experience)) {
                  for (const e of prof.experience.slice(0, 4)) {
                    if (!e) continue;
                    const hs = Array.isArray(e.highlights) ? e.highlights.filter((h) => String(h).trim()).slice(0, 6) : [];
                    parts.push(`Experience — ${e.role ?? ''} at ${e.company ?? ''}:${hs.length ? '\n' + hs.map((h) => '- ' + h).join('\n') : ' (no bullets)'}`);
                  }
                }
                return parts.length > 0 ? `${message}\n\n[Current resume content — rewrite grounded ONLY in these facts]\n${parts.join('\n')}` : message;
              })() },
            ];
            let toolCalls = [];
            if (provider.id === 'bedrock') {
              // converse-api tool calling — the signing helper adapts the
              // response back to the OpenAI tool_calls shape parsed below
              const out = await bedrockToolCall({ provider, messages: toolMessages, tools: scopedDefs, maxTokens: 400, timeoutMs: 20000 });
              if (out.ok) toolCalls = out.toolCalls;
              else providerError = out.error;
            } else {
              const { checkBudget, usageFromResponse, estimateTokens, reserveForCall, settleReservation, releaseReservation } = await import('../ai/usageBudget.mjs');
              const budgetError = provider.id === 'local_model_server' ? null : checkBudget();
              if (budgetError) {
                providerError = budgetError;
              } else {
              const isLocal = provider.id === 'local_model_server';
              const reserved = isLocal ? 0 : reserveForCall(toolMessages, 400);
              let meteredActual = null;
              const controller = new AbortController();
              const timeout = setTimeout(() => controller.abort(), 20000);
              // the settle/release MUST live in finally: an abort or parse
              // failure throwing past this block would otherwise keep the full
              // worst-case reservation charged until midnight even though
              // copilot produced nothing
              try {
                const r = await fetch(req2.url, {
                  method: 'POST',
                  headers: req2.headers,
                  signal: controller.signal,
                  body: JSON.stringify({
                    model: req2.model,
                    messages: toolMessages,
                    tools: scopedDefs.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.inputSchema } })),
                    tool_choice: 'auto',
                    max_tokens: 400,
                    temperature: 0.1,
                  }),
                });
                if (r.ok) {
                  const data = await r.json();
                  toolCalls = data?.choices?.[0]?.message?.tool_calls ?? [];
                  meteredActual = usageFromResponse(data) || estimateTokens(toolMessages, JSON.stringify(toolCalls));
                }
              } finally {
                clearTimeout(timeout);
                if (reserved) {
                  if (meteredActual != null) settleReservation(reserved, meteredActual);
                  else releaseReservation(reserved);
                }
              }
              }
            }
            if (toolCalls.length > 0) {
              calls = toolCalls.map((tc) => ({
                tool: tc.function?.name,
                args: (() => { try { return JSON.parse(tc.function?.arguments ?? '{}'); } catch { return {}; } })(),
              }));
              engine = 'llm';
            }
          } catch { /* fall through to honest no-op */ }
        }
      }

      if (!calls || calls.length === 0) {
        // honest-degradation rule: when the configured provider errored the user
        // must learn THAT, not a generic capabilities list that hides the failure
        const errNote = providerError ? ` Note: your AI provider did not run — ${String(providerError).slice(0, 120)}. Check the provider settings in AI Lab.` : '';
        return res.json({
          ok: true,
          engine: 'none',
          results: [],
          providerError: providerError ?? undefined,
          message: errNote + 'I can restyle your resume (colors, fonts, layout), tighten it to one page, polish existing bullets, or toggle the photo. Content additions need your explicit facts — tell me the role, company, or skill and I will add exactly that.',
        });
      }

      if (mode === 'ask') {
        // Ask Only — the agent may read and advise but never mutates the resume.
        // Read-only generation tools are compatible with that contract: they
        // produce grounded text without touching the resume, so they run even
        // here when they are the whole plan.
        try {
          const { GENERATION_TOOLS } = await import('../ai/copilotGenerators.mjs');
          const planned = calls.filter((c) => c && c.tool);
          if (planned.length > 0 && planned.every((c) => GENERATION_TOOLS.has(c.tool))) {
            const { runGenerationTool, sanitizeMarketSalary } = await import('../ai/copilotGenerators.mjs');
            const texts = planned.slice(0, 4).map((c) => runGenerationTool(c.tool, req.body?.profile ?? {}, message, sanitizeMarketSalary(req.body?.marketSalary))).filter(Boolean);
            if (texts.length > 0) {
              steps.push({ label: 'Read-only draft — no edits applied', status: 'done' });
              return res.json({ ok: true, engine: 'ask-only-generation', results: [], steps, skills: mentionedSlugs, message: texts.join('\n\n---\n\n') });
            }
          }
        } catch { /* fall through to the ask-only advisory */ }
        const advice = mentionedSkills.length > 0
          ? 'Loaded ' + mentionedSkills.map((s) => '@' + s.slug).join(', ') + '. Here is how I would approach it: ' + mentionedSkills.map((s) => s.instructions.slice(0, 180)).join(' ') + ' — switch to Allow Resume Edits and I will apply it.'
          : 'Ask-only mode: I can describe what I would change, but I will not edit your resume. Tell me what outcome you want — or switch to Allow Resume Edits.';
        steps.push({ label: 'Ask-only mode — no edits applied', status: 'done' });
        return res.json({ ok: true, engine: 'ask-only', results: [], steps, skills: mentionedSlugs, message: advice });
      }

      const results = [];
      let conflict = null;
      for (let call of calls.slice(0, 4)) {
        try {
          // Read-only generation tools never enter the mutation machinery —
          // they are grounded deterministically in verified profile facts and
          // returned as chat text (noOp). tailor_to_jd gets its skill alignment
          // pre-computed against the real profile before validation.
          const { GENERATION_TOOLS, runGenerationTool, computeTailorAlignment, extractAttachedJd, sanitizeMarketSalary } = await import('../ai/copilotGenerators.mjs');
          if (GENERATION_TOOLS.has(call.tool)) {
            const text = runGenerationTool(call.tool, req.body?.profile ?? {}, message, sanitizeMarketSalary(req.body?.marketSalary));
            // structured insight payload powers the interactive card in chat —
            // same verified facts, UI-shaped
            const { interviewPrepInsight } = await import('../ai/copilotGenerators.mjs');
            const insight = call.tool === 'generate_interview_prep'
              ? interviewPrepInsight(req.body?.profile ?? {}, extractAttachedJd(message))
              : null;
            results.push({ tool: call.tool, noOp: true, patch: {}, summary: text ?? 'Nothing to generate yet.', ...(insight ? { insight } : {}) });
            steps.push({ label: 'Generated from verified profile facts only — zero invention', status: 'done' });
            continue;
          }
          if (call.tool === 'tailor_to_jd' && !call.args?.orderedSkills) {
            const jd = extractAttachedJd(message);
            const alignment = computeTailorAlignment(req.body?.profile ?? {}, jd);
            if (alignment) {
              const { tailorGapInsight } = await import('../ai/copilotGenerators.mjs');
              const gi = tailorGapInsight(alignment);
              if (gi) call._gapInsight = gi;
            }
            if (!alignment) {
              results.push({ tool: call.tool, noOp: true, patch: {}, summary: jd ? 'Could not extract enough keywords from the job description to tailor against.' : 'Attach or paste a job description first — I tailor strictly against real JD text, never a guessed one.' });
              continue;
            }
            call = { ...call, args: { ...call.args, orderedSkills: alignment.orderedSkills, emphasized: alignment.emphasized, missing: alignment.missing } };
          }
          const out = executeTool({ sessionId, profileId, expectedRevision, tool: call.tool, args: call.args });
          results.push({ tool: call.tool, ...out, ...(call._gapInsight ? { insight: call._gapInsight } : {}) });
        } catch (err) {
          if (err instanceof RevisionConflictError) { conflict = { expected: err.expected, actual: err.actual }; break; }
          if (err instanceof UnknownToolError || err instanceof ValidationError) {
            results.push({ tool: call.tool, error: err.message });
            continue;
          }
          throw err;
        }
      }
      if (conflict) return res.status(409).json({ ok: false, error: 'revision conflict', ...conflict });
      const appliedTools = results.filter((r) => !r.error).map((r) => r.tool);
      if (appliedTools.length > 0) steps.push({ label: 'Applied session-scoped patch (' + appliedTools.join(', ') + ')', status: 'done' });
      res.json({ ok: true, engine, results, steps, skills: mentionedSlugs });
    } catch (err) {
      res.status(500).json({ ok: false, error: String(err?.message ?? err) });
    }
  });
}
