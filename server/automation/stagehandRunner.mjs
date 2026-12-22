import { incrementOtpVerified } from './engineStatus.mjs';
import { humanTypingPlan } from './applyScheduler.mjs';
import { analyzeAndMapForm } from '../ai/formIntelligence.mjs';
// Stagehand 3.7.5 automation runner.
// Live browser mode dynamically imports the SDK so startup is instant and
// zero-key environments still execute the deterministic action plan.

export function getStagehandCapabilities() {
  const llmKey = Boolean(
    process.env.OPENAI_API_KEY || process.env.ANTHROPIC_API_KEY || process.env.GOOGLE_GENERATIVE_AI_API_KEY
  );
  const browserbase = Boolean(process.env.BROWSERBASE_API_KEY);
  return {
    sdkVersion: '3.7.5',
    liveBrowserReady: llmKey,
    envMode: browserbase ? 'BROWSERBASE' : 'LOCAL',
    keys: {
      openai: Boolean(process.env.OPENAI_API_KEY),
      anthropic: Boolean(process.env.ANTHROPIC_API_KEY),
      google: Boolean(process.env.GOOGLE_GENERATIVE_AI_API_KEY),
      browserbase,
    },
  };
}

function randomOtp() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function deriveHumanInputChallenge(formAnalysis) {
  const rows = formAnalysis?.humanInputRequired ?? [];
  if (!Array.isArray(rows) || rows.length === 0) return null;
  return {
    questions: rows.map((row) => ({
      fieldId: row.fieldId,
      label: row.label ?? row.domLabel ?? row.fieldId,
      kind: row.kind ?? 'unmapped-screening-question',
      confidence: row.confidence ?? null,
      inputType: row.inputType ?? 'text',
    })),
    hint: 'Human review required: one or more required/free-text screening questions could not be grounded confidently. Answers are remembered as evidence for future applications.',
  };
}

export async function runStagehandStep({ job, profile, account, tailoredCoverNote, mode, emailOtpGuard, formAnalysis, fields, html, humanInputAnswers, skipHumanInputGate }) {
  // Legacy/corrupted durable workflow rows may be missing snapshots. Never let
  // malformed automation context become a process-crashing TypeError; use safe
  // empty objects and allow the deterministic planner to complete/degrade.
  job = job && typeof job === 'object' ? job : {};
  profile = profile && typeof profile === 'object' ? profile : {};
  account = account && typeof account === 'object' ? account : null;
  tailoredCoverNote = tailoredCoverNote ?? '';
  const caps = getStagehandCapabilities();
  if (!formAnalysis && (fields || html)) {
    formAnalysis = await analyzeAndMapForm({ fields, html, profile, job });
  }
  const humanInputChallenge = deriveHumanInputChallenge(formAnalysis);
  if (humanInputChallenge && !skipHumanInputGate && !(humanInputAnswers?.length > 0)) {
    return {
      mode: mode === 'stagehand-live' && caps.liveBrowserReady ? 'stagehand-live-precheck' : 'deterministic-precheck',
      actions: ['analyze_form', 'pause(awaiting_human_input)'],
      needsEmailVerification: false,
      otpChallenge: null,
      needsHumanInput: true,
      humanInputChallenge,
      formAnalysis: formAnalysis ?? null,
      fill: {
        fullName: profile?.fullName ?? '',
        email: profile?.email || account?.email || '',
        coverNoteChars: (tailoredCoverNote ?? '').length,
      },
    };
  }

  if (mode === 'stagehand-live' && caps.liveBrowserReady) {
    try {
      const { Stagehand } = await import('@browserbasehq/stagehand');
      const stagehand = new Stagehand({
        env: caps.envMode === 'BROWSERBASE' ? 'BROWSERBASE' : 'LOCAL',
        verbose: 0,
      });
      await stagehand.init();
      try {
        const page = stagehand.page;
        await page.goto(job?.url ?? 'about:blank', { waitUntil: 'domcontentloaded' });
        await stagehand.page.act(
          `Fill the job application form with name "${profile?.fullName ?? ''}", email "${profile?.email || account?.email || ''}", and paste the cover note. Type character by character with randomized human pacing around 45-120ms per character, not instant paste-like bursts.`
        );
        const extraction = await stagehand.page.extract(
          'Does this page show an email verification or OTP code gate before final submission? Answer yes or no and describe.'
        );
        const detection = typeof extraction === 'object' && extraction !== null ? JSON.stringify(extraction) : String(extraction);
        const gateHit = /yes|verification|otp|code/i.test(detection);
        await stagehand.close();
        return {
          mode: 'stagehand-live',
          actions: ['goto', 'act(fill_profile)', 'act(attach_cover_note)', 'extract(detect_email_verification_gate)'],
          extraction: detection.slice(0, 400),
          formAnalysis: formAnalysis ?? null,
          fill: {
            fullName: profile?.fullName ?? '',
            email: profile?.email || account?.email || '',
            coverNoteChars: (tailoredCoverNote ?? '').length,
            typingPacing: humanTypingPlan(`${profile?.fullName ?? ''}${tailoredCoverNote ?? ''}`),
          },
          needsEmailVerification: Boolean(emailOtpGuard && gateHit),
          otpChallenge:
            emailOtpGuard && gateHit
              ? {
                  provider: job?.source ?? 'Direct ATS',
                  targetEmail: profile?.email || account?.email || 'connected-inbox',
                  hint: '6-digit verification code required before ATS final submit',
                  demoCode: randomOtp(),
                }
              : null,
        };
      } catch (err) {
        try { await stagehand.close(); } catch { /* already closed */ }
        throw err;
      }
    } catch (err) {
      // fall through to deterministic plan on any live-mode failure
      return deterministicPlan({ job, profile, account, tailoredCoverNote, emailOtpGuard, formAnalysis, humanInputAnswers, liveError: err instanceof Error ? err.message : String(err) });
    }
  }

  return deterministicPlan({ job, profile, account, tailoredCoverNote, emailOtpGuard, formAnalysis, humanInputAnswers });
}

function deterministicPlan({ job, profile, account, tailoredCoverNote, emailOtpGuard, formAnalysis, humanInputAnswers, liveError }) {
  job = job && typeof job === 'object' ? job : {};
  profile = profile && typeof profile === 'object' ? profile : {};
  account = account && typeof account === 'object' ? account : null;
  const typing = humanTypingPlan(`${profile?.fullName ?? ''}${tailoredCoverNote ?? ''}`);
  const actions = [
    'goto',
    `act(fill_profile,human_typing_${typing.msPerCharMin}-${typing.msPerCharMax}ms_per_char)`,
    'act(attach_cover_note)',
    'extract(detect_email_verification_gate)',
  ];
  const triggerOtp =
    Boolean(emailOtpGuard) &&
    (job?.source === 'Direct ATS' || job?.source === 'LinkedIn Index' || job?.simulateOtpCheck === true);

  return {
    mode: liveError ? 'deterministic-fallback' : 'deterministic-plan',
    liveError: liveError ?? null,
    actions,
    formAnalysis: formAnalysis ?? null,
    fill: {
      fullName: profile?.fullName ?? '',
      email: profile?.email || account?.email || '',
      coverNoteChars: (tailoredCoverNote ?? '').length,
      typingPacing: typing,
      humanInputAnswers: humanInputAnswers ?? [],
      mappedFieldCount: formAnalysis?.mappings?.length ?? 0,
    },
    needsHumanInput: false,
    needsEmailVerification: triggerOtp,
    otpChallenge: triggerOtp
      ? {
          provider: job?.source ?? 'Direct ATS',
          targetEmail: profile?.email || account?.email || 'connected-inbox',
          hint: '6-digit verification code required before ATS final submit',
          demoCode: randomOtp(),
        }
      : null,
  };
}

export async function completeStagehandOtpStep({ job, otpCode, workflowId, rehydrationContext }) {
  const actions = ['act(enter_email_otp)', 'act(confirm_final_submit)', 'extract(read_confirmation)'];
  let liveSubmit = false;
  const session = rehydrationContext?.session;
  if (session?.page && otpCode && otpCode.length >= 4) {
    try {
      await session.page.act(`Enter the email verification OTP code ${otpCode} into the verification field, then confirm final submission`);
      actions.unshift('live_session(act_enter_email_otp)');
      liveSubmit = true;
    } catch (err) {
      actions.unshift(`live_session_submit_failed(${(err instanceof Error ? err.message : String(err)).slice(0, 80)})`);
    }
  }
  if (otpCode && otpCode.length >= 4) {
    incrementOtpVerified();
  }
  try {
    await session?.stagehand?.close?.();
  } catch {
    // best-effort browser cleanup
  }
  return {
    mode: liveSubmit ? 'otp-submit-live-rehydrated' : 'otp-submit',
    actions,
    workflowId,
    jobId: job?.id ?? '',
    otpAccepted: Boolean(otpCode && otpCode.length >= 4),
    rehydrated: Boolean(rehydrationContext),
    submittedAt: new Date().toISOString(),
  };
}
