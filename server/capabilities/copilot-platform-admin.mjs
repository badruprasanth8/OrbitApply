/**
 * Declarative capability lane: copilot-platform-admin
 *
 * Platform introspection, routing diagnostics, conformance verification,
 * provider/offline readiness audits, session-scoped undo/redo, draft isolation
 * verification, and deterministic telemetry replay debugging.
 *
 * Never mutates persistent storage directly; session mutations go exclusively
 * through mutationThroughTool -> executeTool.
 */
import os from 'node:os';
import { loadCapabilityRegistry, capabilitySummary } from '../mcp/capabilityRegistry.mjs';
import { evaluateCapabilityConformance } from '../mcp/capabilityConformance.mjs';
import { listSubagents, listRoles, matchRolePack } from '../mcp/declarativeRegistry.mjs';
import { resolveSubagent, hydrateContext } from '../mcp/agentOrchestrator.mjs';
import { listSkills, resolveMentions } from '../mcp/skillsRegistry.mjs';
import { assertDraftOnly } from '../mcp/ruleEngine.mjs';
import { getSession } from '../mcp/resumeTools.mjs';
import { describeProviders, resolveProviderRequest } from '../ai/llmClient.mjs';
import { activeLlmProvider, loadPlatformConfig, evaluateLowSpec } from '../config/platformConfig.mjs';
import { getAutomationTelemetrySummary, readTelemetryJsonl } from '../automation/telemetry.mjs';
import { getStagehandEngineStatus } from '../automation/engineStatus.mjs';
import {
  capabilityText,
  capabilityInsight,
  mutationThroughTool,
  fingerprint,
} from './shared.mjs';

function extractProbeText(message) {
  const raw = String(message ?? '').trim();
  const quoted = raw.match(/["']([^"']{3,300})["']/);
  if (quoted) return quoted[1].trim();
  const afterFor = raw.match(/\bfor\s+(.{3,240})$/i);
  if (afterFor) return afterFor[1].trim();
  return raw;
}

function findMentionedSlug(message, slugs) {
  const lower = String(message ?? '').toLowerCase();
  return slugs.find((slug) => lower.includes(slug.toLowerCase())) ?? null;
}

export const handlers = {
  async 'declarative-capability-loader'({ capability, ctx }) {
    const registry = loadCapabilityRegistry();
    const summary = capabilitySummary();
    const requestedLane = findMentionedSlug(ctx.message, registry.lanes);
    const filtered = requestedLane
      ? registry.capabilities.filter((c) => c.lane === requestedLane)
      : registry.capabilities;
    const builtinCount = filtered.filter((c) => c.builtin).length;
    const overlayCount = filtered.length - builtinCount;
    const asksMutation = /\b(write|create|register|add|install|save|override)\b/i.test(String(ctx.message ?? ''));

    const laneLabel = requestedLane ? ` in lane ${requestedLane}` : ` across ${summary.lanes.length} lane${summary.lanes.length === 1 ? '' : 's'}`;
    const errText = registry.errors.length > 0
      ? ` ${registry.errors.length} schema error${registry.errors.length === 1 ? '' : 's'} detected.`
      : ' Zero schema errors.';
    const writeNote = asksMutation
      ? ' Read-only inspection: use POST /api/capabilities to validate and persist a user overlay manifest.'
      : '';

    return capabilityText(
      capability,
      `Loaded ${filtered.length} declarative capabilities${laneLabel} (${builtinCount} bundled, ${overlayCount} user overlay).${errText}${writeNote}`,
      {
        insight: capabilityInsight('platform-registry', 'Declarative capability registry', {
          total: filtered.length,
          builtinCount,
          overlayCount,
          laneFilter: requestedLane,
          lanes: summary.lanes,
          errorCount: registry.errors.length,
        }),
        data: {
          laneFilter: requestedLane,
          total: filtered.length,
          builtinCount,
          overlayCount,
          lanes: summary.lanes,
          capabilities: filtered.map((c) => ({
            id: c.id,
            lane: c.lane,
            kind: c.kind,
            maturity: c.maturity,
            enabled: c.enabled,
            builtin: c.builtin,
            offline: c.trust.offline,
          })),
          errors: registry.errors,
          ...(asksMutation ? { guidance: 'Write validated user overlays via POST /api/capabilities; lane handlers never write manifests directly.' } : {}),
        },
      },
    );
  },

  async 'dynamic-subagent-router'({ capability, ctx }) {
    const subagents = listSubagents();
    const probe = extractProbeText(ctx.message);
    const resolved = resolveSubagent({ message: probe, category: 'auto' });
    const hydrated = hydrateContext({ profile: ctx.profile ?? {}, history: [], message: probe });
    const enabledCount = subagents.filter((a) => a.enabled).length;

    const routeSummary = resolved.subagent
      ? `Auto-routed probe to subagent "${resolved.subagent.slug}" (category: ${resolved.category ?? 'none'}).`
      : 'No subagent matched the probe with sufficient keyword evidence (honest null fallback).';

    return capabilityText(
      capability,
      `${routeSummary} ${enabledCount}/${subagents.length} declarative subagents enabled.`,
      {
        insight: capabilityInsight('subagent-router', 'Dynamic subagent router', {
          matchedSubagent: resolved.subagent?.slug ?? null,
          category: resolved.category ?? null,
          autoRouted: resolved.autoRouted,
          enabledCount,
          totalSubagents: subagents.length,
          constraints: hydrated.constraints,
        }),
        data: {
          probe,
          resolved: resolved.subagent
            ? {
                slug: resolved.subagent.slug,
                name: resolved.subagent.name,
                title: resolved.subagent.title,
                category: resolved.category,
                autoRouted: resolved.autoRouted,
                allowedActions: resolved.subagent.allowedActions,
                routePriority: resolved.subagent.routePriority,
              }
            : null,
          constraints: hydrated.constraints,
          roleMatch: hydrated.roleMatch
            ? { id: hydrated.roleMatch.pack.id, title: hydrated.roleMatch.pack.title, score: hydrated.roleMatch.score }
            : null,
          subagents: subagents.map((a) => ({
            slug: a.slug,
            title: a.title,
            category: a.category,
            enabled: a.enabled,
            builtin: a.builtin,
            routePriority: a.routePriority,
            keywordCount: a.routeKeywords.length,
            allowedActionCount: a.allowedActions.length,
          })),
        },
      },
    );
  },

  async 'role-pack-loader'({ capability, ctx }) {
    const roles = listRoles();
    const matched = matchRolePack(ctx.profile ?? {});
    const requestedId = findMentionedSlug(ctx.message, roles.map((r) => r.id));
    const requestedPack = requestedId ? roles.find((r) => r.id === requestedId) ?? null : null;
    const activePack = requestedPack ?? matched?.pack ?? null;

    const summary = matched
      ? `Matched profile to role pack "${matched.pack.title}" (${matched.pack.id}, score ${matched.score}) out of ${roles.length} loaded packs.${requestedPack && requestedPack.id !== matched.pack.id ? ` Also showing requested pack "${requestedPack.title}".` : ''}`
      : `No domain role pack matched the current profile honestly out of ${roles.length} loaded packs.${requestedPack ? ` Showing requested pack "${requestedPack.title}".` : ''}`;

    return capabilityText(
      capability,
      summary,
      {
        insight: capabilityInsight('role-pack', 'Domain role pack loader', {
          matchedId: matched?.pack.id ?? null,
          matchedTitle: matched?.pack.title ?? null,
          score: matched?.score ?? 0,
          requestedId,
          totalPacks: roles.length,
        }),
        data: {
          matched: matched
            ? {
                id: matched.pack.id,
                title: matched.pack.title,
                score: matched.score,
                scoringWeights: matched.pack.scoringWeights,
                expectedSections: matched.pack.expectedSections,
                gapCoachingRules: matched.pack.gapCoachingRules,
              }
            : null,
          inspected: activePack
            ? {
                id: activePack.id,
                title: activePack.title,
                builtin: activePack.builtin,
                keywords: activePack.keywords,
                scoringWeights: activePack.scoringWeights,
                expectedSections: activePack.expectedSections,
                gapCoachingRules: activePack.gapCoachingRules,
              }
            : null,
          availablePacks: roles.map((r) => ({
            id: r.id,
            title: r.title,
            builtin: r.builtin,
            keywordCount: r.keywords.length,
          })),
        },
      },
    );
  },

  async 'custom-skill-loader'({ capability, ctx }) {
    const skills = listSkills();
    const mentions = resolveMentions(String(ctx.message ?? ''));
    const enabledCount = skills.filter((s) => s.enabled).length;
    const customCount = skills.filter((s) => !s.builtin).length;
    const asksWrite = /\b(create|import|upload|toggle|enable|disable|delete|remove)\b/i.test(String(ctx.message ?? ''));

    const mentionText = mentions.length > 0 ? ` Resolved enabled mentions: ${mentions.map((m) => `@${m}`).join(', ')}.` : '';
    const writeNote = asksWrite
      ? ' Read-only inspection: create, import, or toggle SKILL.md definitions through the skills API so frontmatter validation persists safely.'
      : '';

    return capabilityText(
      capability,
      `Loaded ${skills.length} SKILL.md definitions (${enabledCount} enabled, ${customCount} custom user overlay).${mentionText}${writeNote}`,
      {
        insight: capabilityInsight('custom-skills', 'Custom SKILL.md loader', {
          total: skills.length,
          enabledCount,
          customCount,
          resolvedMentions: mentions,
        }),
        data: {
          total: skills.length,
          enabledCount,
          customCount,
          resolvedMentions: mentions,
          skills: skills.map((s) => ({
            slug: s.slug,
            name: s.name,
            description: s.description,
            enabled: s.enabled,
            builtin: s.builtin,
          })),
          ...(asksWrite ? { contract: 'SKILL.md requires --- frontmatter with name and description (>=10 chars), followed by instructions (>=10 chars).' } : {}),
        },
      },
    );
  },

  async 'capability-conformance-test'({ capability, ctx }) {
    const report = evaluateCapabilityConformance();
    const lanes = [...new Set(report.rows.map((r) => r.lane))].sort();
    const requestedLane = findMentionedSlug(ctx.message, lanes);
    const rows = requestedLane ? report.rows.filter((r) => r.lane === requestedLane) : report.rows;
    const failedRows = rows.filter((r) => !r.ok);
    const passedCount = rows.length - failedRows.length;
    const scopedOk = failedRows.length === 0 && report.registryErrors.length === 0;

    const scopeLabel = requestedLane ? ` in lane ${requestedLane}` : '';
    const summary = scopedOk
      ? `Conformance passed: ${passedCount}/${rows.length} capabilities verified${scopeLabel} with zero manifest schema or Trust Shield failures.`
      : `Conformance reported ${failedRows.length} failing capabilit${failedRows.length === 1 ? 'y' : 'ies'} (${passedCount}/${rows.length} passed${scopeLabel}) and ${report.registryErrors.length} registry error${report.registryErrors.length === 1 ? '' : 's'}.`;

    return capabilityText(
      capability,
      summary,
      {
        insight: capabilityInsight('conformance-report', 'Capability conformance harness', {
          ok: scopedOk,
          laneFilter: requestedLane,
          total: rows.length,
          passed: passedCount,
          failed: failedRows.length,
          registryErrorCount: report.registryErrors.length,
        }),
        data: {
          ok: scopedOk,
          laneFilter: requestedLane,
          total: rows.length,
          passed: passedCount,
          failed: failedRows.length,
          registryErrors: report.registryErrors,
          failedRows,
          byLane: lanes.map((lane) => {
            const laneRows = report.rows.filter((r) => r.lane === lane);
            return {
              lane,
              total: laneRows.length,
              passed: laneRows.filter((r) => r.ok).length,
              failed: laneRows.filter((r) => !r.ok).length,
            };
          }),
        },
      },
    );
  },

  async 'model-provider-health'({ capability }) {
    const described = describeProviders();
    const active = activeLlmProvider();
    const { config, missingEnv, source } = loadPlatformConfig();
    const resolvedReq = resolveProviderRequest(active);
    const isOfflineSafe = active.id === 'byo_hbs_paste' || active.id === 'local_model_server';

    const statusLabel = active.configured ? 'configured' : 'missing credentials';
    const networkNote = 'Deterministic local configuration check only (no live network probe or paid inference call sent; credentials stay redacted).';

    return capabilityText(
      capability,
      `Active provider "${active.id}" (${active.model || 'manual'}) is ${statusLabel} from ${source} config.${missingEnv.length > 0 ? ` Missing env vars: ${missingEnv.join(', ')}.` : ''} ${networkNote}`,
      {
        insight: capabilityInsight('provider-health', 'Model provider readiness', {
          activeProvider: active.id,
          model: active.model || null,
          configured: active.configured,
          offlineSafe: isOfflineSafe,
          configSource: source,
          missingEnvCount: missingEnv.length,
        }),
        data: {
          deterministic: true,
          liveProbePerformed: false,
          configSource: source,
          missingEnv,
          active: {
            id: active.id,
            model: active.model || null,
            deployment: active.deployment || null,
            configured: active.configured,
            offlineSafe: isOfflineSafe,
            endpointResolved: Boolean(resolvedReq),
            timeoutMs: active.timeoutMs,
            maxTokens: active.maxTokens,
            localConcurrencyLimit: Math.max(1, Number(process.env.ORBITAPPLY_LLM_CONCURRENCY ?? 1) || 1),
          },
          edition: config.platform?.edition ?? 'open-core',
          providers: described.providers.map((p) => ({
            id: p.id,
            label: p.label,
            cost: p.cost,
            needsKey: p.needsKey,
            configured: p.needsKey ? p.hasKey : true,
            model: p.model || p.deployment || null,
          })),
        },
      },
    );
  },

  async 'offline-fallback-mode'({ capability }) {
    const registry = loadCapabilityRegistry();
    const active = activeLlmProvider();
    const supported = registry.capabilities.filter((c) => c.trust.offline === 'supported');
    const degraded = registry.capabilities.filter((c) => c.trust.offline === 'degraded');
    const unavailable = registry.capabilities.filter((c) => c.trust.offline === 'unavailable');

    const totalRamGb = Math.round((os.totalmem() / (1024 ** 3)) * 10) / 10;
    const freeRamGb = Math.round((os.freemem() / (1024 ** 3)) * 10) / 10;
    const cpuCores = os.cpus()?.length ?? 1;
    const hardware = evaluateLowSpec({ ram: { totalGb: totalRamGb, freeGb: freeRamGb }, cpu: { cores: cpuCores } });
    const providerOfflineCapable = active.id === 'byo_hbs_paste' || active.id === 'local_model_server';

    return capabilityText(
      capability,
      `Deterministic offline audit: ${supported.length}/${registry.capabilities.length} capabilities work fully offline, ${degraded.length} run in degraded deterministic mode, and ${unavailable.length} require network. Active provider "${active.id}" is ${providerOfflineCapable ? 'local/offline-capable' : 'cloud-dependent (falls back to deterministic handlers offline)'}.`,
      {
        insight: capabilityInsight('offline-fallback', 'Offline fallback readiness', {
          deterministic: true,
          supportedCount: supported.length,
          degradedCount: degraded.length,
          unavailableCount: unavailable.length,
          providerOfflineCapable,
          lowSpecHardware: hardware.lowSpec,
        }),
        data: {
          deterministic: true,
          activeProvider: active.id,
          providerOfflineCapable,
          fallbackStrategy: 'byo_hbs_paste + deterministic local handlers',
          counts: {
            total: registry.capabilities.length,
            supported: supported.length,
            degraded: degraded.length,
            unavailable: unavailable.length,
          },
          degradedIds: degraded.map((c) => c.id),
          unavailableIds: unavailable.map((c) => c.id),
          hardware: {
            totalRamGb,
            freeRamGb,
            cpuCores,
            lowSpec: hardware.lowSpec,
            workerCap: hardware.workerCap,
            recommendation: hardware.recommendation,
          },
        },
      },
    );
  },

  async 'undo-redo-session'({ capability, ctx }) {
    const text = String(ctx.message ?? '').toLowerCase();
    const wantsRedo = /\b(redo|re-apply|reapply)\b/.test(text);
    const wantsUndo = /\b(undo|revert|roll\s*back|rollback)\b/.test(text);
    const wantsInspectOnly = !wantsRedo && !wantsUndo && /\b(check|inspect|status|depth|history)\b/.test(text);

    if (wantsInspectOnly) {
      if (!ctx.sessionId || !ctx.profileId) {
        return capabilityText(
          capability,
          'Undo/redo session status requires both sessionId and profileId to inspect the isolated stack.',
          { data: { sessionScoped: false } },
        );
      }
      const session = getSession(ctx.sessionId, ctx.profileId);
      return capabilityText(
        capability,
        `Session revision ${session.revision}: ${session.undoStack.length} undoable change${session.undoStack.length === 1 ? '' : 's'}, ${session.redoStack.length} redoable change${session.redoStack.length === 1 ? '' : 's'}.`,
        {
          insight: capabilityInsight('undo-redo-status', 'Session undo/redo stack', {
            revision: session.revision,
            undoDepth: session.undoStack.length,
            redoDepth: session.redoStack.length,
          }),
          data: {
            revision: session.revision,
            undoDepth: session.undoStack.length,
            redoDepth: session.redoStack.length,
          },
        },
      );
    }

    const tool = wantsRedo ? 'redo_last_change' : 'undo_last_change';
    const result = mutationThroughTool({ capability, ctx, tool, args: {} });
    const isEmptyPatch = !result.patch || Object.keys(result.patch).length === 0;
    return {
      ...result,
      ...(isEmptyPatch ? { noOp: true } : {}),
      data: {
        action: wantsRedo ? 'redo' : 'undo',
        revision: result.revision,
        applied: !isEmptyPatch,
      },
    };
  },

  async 'draft-isolation'({ capability, ctx }) {
    const draftBoundary = assertDraftOnly();
    const hasScope = Boolean(ctx.sessionId && ctx.profileId);
    const session = hasScope ? getSession(ctx.sessionId, ctx.profileId) : null;
    const expectedRevision = typeof ctx.expectedRevision === 'number' ? ctx.expectedRevision : null;
    const revisionState = !session
      ? 'unscoped'
      : expectedRevision === null
        ? 'unspecified'
        : expectedRevision === session.revision
          ? 'aligned'
          : 'stale';

    const summary = hasScope
      ? `Draft isolation verified for scope "${ctx.sessionId}:${ctx.profileId}" (revision ${session.revision}, concurrency check: ${revisionState}, draftOnly: ${draftBoundary.draftOnly}). Lane handlers cannot write directly to persistence.`
      : `Draft-only rule-engine boundary verified (draftOnly: ${draftBoundary.draftOnly}), but no sessionId/profileId scope was supplied; scoped session mutations will be rejected until both identifiers are provided.`;

    return capabilityText(
      capability,
      summary,
      {
        insight: capabilityInsight('draft-isolation', 'Session draft isolation', {
          draftOnly: draftBoundary.draftOnly,
          sessionScoped: hasScope,
          revision: session?.revision ?? null,
          revisionState,
        }),
        data: {
          draftOnly: draftBoundary.draftOnly,
          sessionScoped: hasScope,
          sessionKey: hasScope ? `${ctx.sessionId}:${ctx.profileId}` : null,
          revision: session?.revision ?? null,
          expectedRevision,
          revisionState,
          undoDepth: session?.undoStack.length ?? 0,
          redoDepth: session?.redoStack.length ?? 0,
          invariants: [
            'session-keyed undo/redo stacks (${sessionId}:${profileId})',
            'optimistic-concurrency expectedRevision guard in executeTool',
            'rule-engine assertDraftOnly persistence boundary',
          ],
        },
      },
    );
  },

  async 'telemetry-replay-debugger'({ capability, ctx }) {
    const telemetrySummary = getAutomationTelemetrySummary();
    const engineStatus = getStagehandEngineStatus();
    const allRecords = readTelemetryJsonl('low-confidence-mappings.jsonl');
    const knownPortals = [...new Set(allRecords.map((r) => String(r.portal ?? '').toLowerCase()).filter(Boolean))];
    const portalFilter = findMentionedSlug(ctx.message, knownPortals.length > 0 ? knownPortals : ['greenhouse', 'lever', 'workday', 'ashby', 'icims']);
    const filtered = portalFilter
      ? allRecords.filter((r) => String(r.portal ?? '').toLowerCase() === portalFilter)
      : allRecords;
    const recentEvents = filtered.slice(-10).reverse();
    const replayDigest = fingerprint({
      portalFilter,
      total: filtered.length,
      state: engineStatus.state,
      totalRuns: engineStatus.totalRuns,
      latestTs: recentEvents[0]?.ts ?? null,
    });

    const portalNote = portalFilter ? ` for portal "${portalFilter}"` : '';
    return capabilityText(
      capability,
      `Telemetry replay digest ${replayDigest}: ${filtered.length} low-confidence mapping event${filtered.length === 1 ? '' : 's'}${portalNote}; Stagehand engine is ${engineStatus.state} (${engineStatus.totalRuns} run${engineStatus.totalRuns === 1 ? '' : 's'}, ${engineStatus.groundingViolations} grounding violation${engineStatus.groundingViolations === 1 ? '' : 's'}).`,
      {
        insight: capabilityInsight('telemetry-replay', 'Telemetry replay debugger', {
          replayDigest,
          portalFilter,
          eventCount: filtered.length,
          engineState: engineStatus.state,
          totalRuns: engineStatus.totalRuns,
          groundingViolations: engineStatus.groundingViolations,
        }),
        data: {
          deterministic: true,
          replayDigest,
          portalFilter,
          totalLowConfidenceMappings: telemetrySummary.lowConfidenceMappings,
          filteredCount: filtered.length,
          engineStatus,
          recentEvents,
        },
      },
    );
  },
};

export default handlers;
