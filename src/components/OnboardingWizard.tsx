import { useMemo, useRef, useState } from 'react';
import { useHostedMode } from './HostedAccountMenu';
import { motion, AnimatePresence } from 'framer-motion';
import { Upload, ChevronDown, AlertTriangle, Check } from 'lucide-react';
import type { ResumeProfile, ResumeTemplateId, ExperienceItem } from '../types';
import { EMPTY_PROFILE } from '../data/defaults';
import { parseUploadedResumeText } from '../lib/resumeParser';
import { extractEmbeddedPhoto } from '../lib/photoExtract';
import { extractResumeTextSmart } from '../lib/pdfText';
import { PhotoUploader } from './PhotoUploader';
import { LowSpecBanner } from './LowSpecBanner';
import { profileCompletion, requiredMissing, isProfileReady } from '../lib/onboarding';
import { polishBullets } from '../lib/bulletPolisher';
import { DEFAULT_RESUME_DESIGN, clampDesignConfig, RESUME_TEMPLATES } from '../lib/resumeDesign';
import { TemplateGallery } from './TemplateGallery';
import { ResumeSheetFrame } from './resume/ResumeSheetFrame';

/* ---------- Dotted circular progress ring ---------- */
function DottedProgressRing({ pct, size = 128 }: { pct: number; size?: number }) {
  const stroke = 7;
  const r = (size - stroke) / 2 - 2;
  const c = 2 * Math.PI * r;
  const filled = (pct / 100) * c;
  return (
    <div className="relative" style={{ width: size, height: size }} data-testid="onboarding-progress-ring">
      <svg width={size} height={size} className="-rotate-90">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#D7DCE2" strokeWidth={stroke} strokeLinecap="round" strokeDasharray="1 9" />
        <circle
          cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#0052CC" strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={`${filled} ${c - filled}`}
          style={{ transition: 'stroke-dasharray 400ms ease' }}
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">
        <span className="font-mono text-xl font-bold text-[#0F172A] tabular-nums" data-testid="onboarding-progress-pct">{pct}%</span>
      </div>
    </div>
  );
}

/* ---------- collapsible section ---------- */
function Section({
  title, open, onToggle, needsReview, children,
}: { title: string; open: boolean; onToggle: () => void; needsReview: boolean; children: React.ReactNode }) {
  return (
    <div className={`rounded-md border transition-colors ${needsReview ? 'border-[#F59E0B]/70 bg-[#FFFBEB]/40' : 'border-[#E2E8F0] bg-white'}`}>
      <button type="button" onClick={onToggle} className="w-full flex items-center gap-2 px-4 py-3 text-left">
        <ChevronDown size={14} className={`text-[#475569] transition-transform ${open ? '' : '-rotate-90'}`} />
        <span className="flex-1 text-sm font-semibold text-[#0F172A]">{title}</span>
        {needsReview && (
          <span className="flex items-center gap-1 text-[10px] font-medium text-[#B45309] bg-[#F59E0B]/15 px-2 py-0.5 rounded-full">
            <AlertTriangle size={10} /> Needs review
          </span>
        )}
        {!needsReview && <Check size={13} className="text-[#10B981]" />}
      </button>
      {open && <div className="px-4 pb-4 pt-1 space-y-3">{children}</div>}
    </div>
  );
}

function Field({
  label, value, onChange, missing, placeholder, textarea,
}: { label: string; value: string; onChange: (v: string) => void; missing?: boolean; placeholder?: string; textarea?: boolean }) {
  const cls = `w-full rounded-md px-3 py-2 text-sm text-[#0F172A] outline-none transition-all duration-150 bg-white border focus:shadow-[0_0_0_2px_#0052CC] ${
    missing ? 'border-[#F59E0B] shadow-[0_0_0_1px_#F59E0B]' : 'border-[#E2E8F0]'
  }`;
  return (
    <label className="block">
      <span className="flex items-center gap-1.5 text-[11px] font-medium text-[#475569] mb-1">
        {label}
        {missing && <span className="text-[9px] font-semibold text-[#B45309] bg-[#F59E0B]/15 px-1.5 py-px rounded-full">missing</span>}
      </span>
      {textarea
        ? <textarea rows={3} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className={`${cls} resize-y`} />
        : <input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className={cls} />}
    </label>
  );
}

export type OnboardingGoal = 'build-resume' | 'tailor-jd' | 'apply-jobs';

export function OnboardingWizard({
  initialProfile,
  onSaveProfile,
  onComplete,
  notify,
}: {
  initialProfile: ResumeProfile;
  onSaveProfile: (p: ResumeProfile) => void;
  /** Called when the user locks in a template — host typically routes to Market + triggers the scan. */
  onComplete: () => void;
  notify: (msg: string) => void;
}) {
  const hosted = useHostedMode();
  const [draft, setDraft] = useState<ResumeProfile>(() => ({ ...EMPTY_PROFILE, ...initialProfile }));
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [celebrating, setCelebrating] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState<ResumeTemplateId | null>(null);
  const [extracting, setExtracting] = useState(false);
  const [extractStage, setExtractStage] = useState<'reading' | 'text' | 'ai'>('reading');
  const [extractSeconds, setExtractSeconds] = useState(0);
  const [extracted, setExtracted] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [openSection, setOpenSection] = useState('personal');
  // Raw-text editing state for the skills field: parsing on every keystroke
  // and re-deriving the input value from the parsed array eats the separators
  // as you type ("alpha, beta" → "alphabeta" — the comma+space vanish into
  // trim/filter), making manual entry impossible. Type freely in raw text;
  // parse into the draft on each change but never re-derive the text except
  // when extraction fills skills externally.
  const [skillsText, setSkillsText] = useState(() => (initialProfile?.skills ?? []).join(', '));
  const skillsSyncedFrom = useRef((initialProfile?.skills ?? []).join('|'));
  const fileRef = useRef<HTMLInputElement>(null);

  const completion = useMemo(() => profileCompletion(draft), [draft]);
  const missing = useMemo(() => requiredMissing(draft), [draft]);
  const ready = isProfileReady(draft);
  const design = useMemo(() => clampDesignConfig(draft.design ?? DEFAULT_RESUME_DESIGN), [draft.design]);
  const patch = (p: Partial<ResumeProfile>) => setDraft((d) => ({ ...d, ...p }));
  const slotMissing = (key: string) => completion.slots.find((s) => s.key === key)?.filled === false;

  const handleFile = async (file: File) => {
    if (!/\.(pdf|docx|txt|png|jpe?g|webp)$/i.test(file.name)) {
      notify('Unsupported file type — upload a .pdf, .docx, .txt, or an image (.png/.jpg) resume');
      return;
    }
    setExtracting(true);
    setExtractStage('reading');
    setExtractSeconds(0);
    const timer = setInterval(() => setExtractSeconds((n) => n + 1), 1000);
    try {
      const smart = await extractResumeTextSmart(file);
      const text = smart.text;
      setExtractStage('ai');
      // Hybrid extraction: when a live AI provider is connected, the local model
      // structures the resume text (server-side, anti-fabrication constrained to
      // facts present in the text). Deterministic parsing runs regardless as the
      // base layer and the fallback — the merge prefers whichever filled each field.
      const { hybridExtractResume } = await import('../lib/hybridExtract');
      const { parsed, engine } = await hybridExtractResume(text, draft, parseUploadedResumeText);
      const llmUsed = engine === 'llm';
      const embeddedPhoto = await extractEmbeddedPhoto(file);
      if (embeddedPhoto && !parsed.photoUrl) {
        parsed.photoUrl = embeddedPhoto;
        parsed.showPhoto = true;
      }
      setDraft(parsed);
      setExtracted(true);
      const engineNote = llmUsed ? 'AI-assisted extraction' : 'local extraction';
      const warningNote = smart.warnings?.[0]?.message ? ` — ${smart.warnings[0].message}` : '';
      notify((embeddedPhoto ? `Extracted career graph + headshot photo from ${file.name} (${engineNote})` : `Extracted career graph from ${file.name} (${engineNote})`) + warningNote);
      setStep(2);
      setOpenSection('personal');
    } catch (err) {
      notify(err instanceof Error && err.message.length > 8 ? err.message : 'Could not parse that file — try a plain-text export');
    } finally {
      clearInterval(timer);
      setExtracting(false);
      setExtractStage('reading');
    }
  };

  const finish = () => {
    onSaveProfile(draft);
    notify('Profile validated — generating resume previews across all templates');
    setStep(3);
  };

  const confirmTemplate = () => {
    // dead clicks are silent failures (#367): the CTA reads as the path
    // forward but no-op'd without a selection, stranding onboarding users
    // with zero feedback about what the wizard wanted from them.
    if (!selectedTemplate) {
      notify('Pick a design first — click any template below, then continue');
      return;
    }
    const tpl = RESUME_TEMPLATES.find((t) => t.id === selectedTemplate);
    if (tpl) {
      const withDesign = { ...draft, design: clampDesignConfig(tpl.config) };
      setDraft(withDesign);
      onSaveProfile(withDesign);
      notify(`Locked in ${tpl.name} — scanning the market for predicted roles`);
    }
    // completion moment (#515): the wizard used to end in silence — a short
    // celebratory beat marks the milestone, then the workspace opens.
    setCelebrating(true);
    setTimeout(() => onComplete(), 1600);
  };


/** Named stepper in the resume-now builder pattern — connected circles that
 *  fill as stages complete, labels always visible so the user knows where
 *  they are. Replaces the anonymous dashes: progress you can read. */
const WIZARD_STAGES = [
  { n: 1, label: 'Upload' },
  { n: 2, label: 'Verify details' },
  { n: 3, label: 'Choose design' },
] as const;

function WizardStepper({ step, testId }: { step: 1 | 2 | 3; testId?: string }) {
  return (
    <div className="flex items-center gap-0" role="list" aria-label="Onboarding progress" data-testid={testId ?? 'wizard-stepper'}>
      {WIZARD_STAGES.map((s, i) => {
        const done = step > s.n;
        const active = step === s.n;
        return (
          <div key={s.n} className="flex items-center" data-testid={`wizard-stage-${s.n}${active ? '-active' : done ? '-done' : ''}`}>
            {i > 0 && (
              <div className={`h-0.5 w-6 sm:w-10 mx-1 rounded-full transition-colors ${step > s.n - 1 ? 'bg-[#10B981]' : 'bg-[#D7DCE2]'}`} />
            )}
            <div
              role="listitem"
              className="flex flex-col items-center gap-1"
              aria-current={active ? 'step' : undefined}
            >
              <span className="sr-only">{`${s.label} — ${done ? 'completed' : active ? 'current step' : 'upcoming'}`}</span>
              <span
                aria-hidden="true"
                className={`w-7 h-7 rounded-full flex items-center justify-center text-[11px] font-bold transition-all ${
                  done
                    ? 'bg-[#10B981] text-white'
                    : active
                      ? 'bg-[#0052CC] text-white ring-4 ring-[#0052CC]/15'
                      : 'bg-white border-2 border-[#D7DCE2] text-[#94A3B8]'
                }`}
              >
                {done ? <Check size={13} strokeWidth={3} /> : s.n}
              </span>
              <span className={`text-[9.5px] font-medium whitespace-nowrap ${active ? 'text-[#0F172A]' : done ? 'text-[#10B981]' : 'text-[#94A3B8]'}`}>
                {s.label}
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

  /* ------- Step 3: multi-template masonry gallery ------- */
  if (step === 3) {
    return (
      <div className="h-full flex flex-col max-w-[1400px] mx-auto py-2 px-1">
        {celebrating && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-white/90 backdrop-blur-sm"
            data-testid="onboarding-completion"
          >
            <motion.div
              initial={{ scale: 0.85, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ type: 'spring', stiffness: 260, damping: 20 }}
              className="text-center"
            >
              <span className="mx-auto w-16 h-16 rounded-full bg-[#10B981] flex items-center justify-center shadow-lg">
                <Check size={30} strokeWidth={3} className="text-white" />
              </span>
              <div className="mt-4 text-xl font-bold text-[#0F172A]">Profile ready</div>
              <div className="mt-1 text-sm text-[#475569]">Your verified career graph is built — scanning the market next</div>
            </motion.div>
          </motion.div>
        )}
        <div className="flex items-center gap-4 mb-3">
          <DottedProgressRing pct={100} size={64} />
          <div className="flex-1">
            <h2 className="text-lg font-bold text-[#0F172A]">Choose your resume design</h2>
            <p className="text-xs text-[#475569] mt-0.5">Every variant below is rendered live with your verified career data. Click to select, then continue to market role prediction.</p>
            <div className="mt-2.5">
              <WizardStepper step={3} />
            </div>
          </div>
        </div>
        <TemplateGallery
          profile={draft}
          selectedId={selectedTemplate}
          onSelect={setSelectedTemplate}
          onConfirm={confirmTemplate}
          confirmLabel="Next: Predict Target Roles →"
        />
      </div>
    );
  }

  /* ------- Steps 1-2: split layout ------- */
  return (
    <div className="h-full flex flex-col md:flex-row gap-5 max-w-[1240px] mx-auto py-2 px-2 md:px-0 overflow-y-auto md:overflow-visible" data-testid="onboarding-wizard">
      {/* Left column */}
      <div className="flex-1 min-w-0 flex flex-col gap-4 md:overflow-y-auto md:pr-1 pb-4">
        <div className="flex items-center gap-5">
          <DottedProgressRing pct={completion.pct} />
          <div>
            <h2 className="text-lg font-bold text-[#0F172A]">Build your profile</h2>
            <p className="text-xs text-[#475569] mt-0.5">
              {step === 1 ? 'Upload a resume to auto-extract your career graph' : 'Review extracted fields and fill the gaps'}
            </p>
            <div className="mt-2.5">
              <WizardStepper step={step} />
            </div>
          </div>
        </div>

        {step === 1 && (
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-4">
            <LowSpecBanner testId="low-spec-banner-step1" />
            <div
              data-testid="onboarding-dropzone"
              onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                const f = e.dataTransfer.files?.[0];
                if (f) void handleFile(f);
              }}
              onClick={() => fileRef.current?.click()}
              className={`cursor-pointer rounded-md border-2 border-dashed px-6 py-12 flex flex-col items-center gap-3 text-center transition-colors ${
                dragOver ? 'border-[#0052CC] bg-[#EBF4FF]' : 'border-[#C7D0DA] bg-white hover:border-[#0052CC]/60'
              }`}
            >
              <span className="w-12 h-12 rounded-full bg-[#EBF4FF] text-[#0052CC] flex items-center justify-center">
                <Upload size={20} strokeWidth={1.8} />
              </span>
              <div className="text-sm font-semibold text-[#0F172A]">
                {extracting
                  ? extractStage === 'ai'
                    ? `AI is structuring your career graph… ${extractSeconds}s — ${hosted ? 'the free shared model' : 'the local model'} can take a minute or two`
                    : 'Reading and extracting text…'
                  : 'Drop your resume here, or click to browse'}
              </div>
              <div className="text-xs text-[#475569]">Accepts .pdf, .docx, .txt or image scans (.png/.jpg) — OCR + extraction fill the form and knowledge graph automatically</div>
              <input
                ref={fileRef}
                type="file"
                accept=".pdf,.docx,.txt,.png,.jpg,.jpeg,.webp"
                className="hidden"
                data-testid="onboarding-file-input"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleFile(f);
                }}
              />
            </div>
            <div className="text-center">
              <button
                data-testid="onboarding-scratch-link"
                onClick={() => { setStep(2); setOpenSection('personal'); }}
                className="text-xs font-medium text-[#0052CC] hover:underline"
              >
                Or start from scratch
              </button>
            </div>
          </motion.div>
        )}

        {step === 2 && (
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="space-y-3">
            <Section title="Personal Info" open={openSection === 'personal'} onToggle={() => setOpenSection(openSection === 'personal' ? '' : 'personal')}
              needsReview={slotMissing('fullName') || slotMissing('email') || slotMissing('headline')}>
              <div className="mb-3 pb-3 border-b border-[#F1F3F5]">
                <PhotoUploader
                  photoUrl={draft.photoUrl}
                  showPhoto={draft.showPhoto !== false}
                  fullName={draft.fullName}
                  onChange={(p) => patch(p)}
                  notify={notify}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Full name" value={draft.fullName} missing={slotMissing('fullName')} onChange={(v) => patch({ fullName: v })} placeholder="Ada Lovelace" />
                <Field label="Email" value={draft.email} missing={slotMissing('email')} onChange={(v) => patch({ email: v })} placeholder="ada@example.com" />
                <Field label="Professional headline" value={draft.headline} missing={slotMissing('headline')} onChange={(v) => patch({ headline: v })} placeholder="Senior Frontend Engineer" />
                <Field label="Phone" value={draft.phone} missing={slotMissing('phone')} onChange={(v) => patch({ phone: v })} placeholder="+1 555 0100" />
                <Field label="Location" value={draft.location} missing={slotMissing('location')} onChange={(v) => patch({ location: v })} placeholder="New York, NY" />
                <Field label="LinkedIn URL" value={draft.linkedInUrl} missing={slotMissing('linkedInUrl')} onChange={(v) => patch({ linkedInUrl: v })} placeholder="https://linkedin.com/in/…" />
              </div>
            </Section>

            <Section title="Summary" open={openSection === 'summary'} onToggle={() => setOpenSection(openSection === 'summary' ? '' : 'summary')} needsReview={slotMissing('summary')}>
              <Field label="Professional summary" value={draft.summary} missing={slotMissing('summary')} textarea onChange={(v) => patch({ summary: v })} placeholder="2-3 sentence pitch with your strongest quantified outcomes…" />
            </Section>

            <Section title="Skills" open={openSection === 'skills'} onToggle={() => setOpenSection(openSection === 'skills' ? '' : 'skills')} needsReview={slotMissing('skills')}>
              {(() => {
                const serialized = draft.skills.join('|');
                if (serialized !== skillsSyncedFrom.current) {
                  // external fill (extraction) — adopt, and treat as the new sync point
                  skillsSyncedFrom.current = serialized;
                  const text = draft.skills.join(', ');
                  if (text !== skillsText) setSkillsText(text);
                }
                return null;
              })()}
              <Field
                label={`Skills (${draft.skills.filter((s) => s.trim()).length}/3 minimum) — comma separated`}
                value={skillsText}
                missing={slotMissing('skills')}
                onChange={(v) => {
                  setSkillsText(v);
                  const parsed = v.split(',').map((s) => s.trim()).filter(Boolean);
                  skillsSyncedFrom.current = parsed.join('|');
                  patch({ skills: parsed });
                }}
                placeholder="typescript, react, node.js"
              />
            </Section>

            <Section title="Experience" open={openSection === 'experience'} onToggle={() => setOpenSection(openSection === 'experience' ? '' : 'experience')} needsReview={slotMissing('experience')}>

              {draft.experience.map((exp: ExperienceItem, expIdx: number) => (
                <div key={exp.id} className="grid grid-cols-2 gap-3 border-t border-[#E2E8F0] pt-3 first:border-0 first:pt-0" data-testid={`wizard-exp-entry-${expIdx}`}>
                  <div className="col-span-2 flex items-center gap-2 -mb-1">
                    <span className="text-[10px] font-mono font-semibold tracking-wider text-[#475569] uppercase">Role {expIdx + 1}</span>
                    <span className="flex-1" />
                    <button
                      data-testid={`wizard-exp-delete-${expIdx}`}
                      onClick={() => patch({ experience: draft.experience.filter((x) => x.id !== exp.id) })}
                      className="text-[10px] font-medium text-[#BE123C] hover:bg-[#FEF2F2] rounded px-1.5 py-0.5"
                    >
                      Delete
                    </button>
                  </div>
                  <Field label="Role" value={exp.role} missing={!exp.role.trim()} onChange={(v) => patch({ experience: draft.experience.map((x) => (x.id === exp.id ? { ...x, role: v } : x)) })} />
                  <Field label="Company" value={exp.company} missing={!exp.company.trim()} onChange={(v) => patch({ experience: draft.experience.map((x) => (x.id === exp.id ? { ...x, company: v } : x)) })} />
                  <Field label="Duration" value={exp.duration} onChange={(v) => patch({ experience: draft.experience.map((x) => (x.id === exp.id ? { ...x, duration: v } : x)) })} placeholder="2021 — Present" />
                  <div className="col-span-2">
                    <Field label="Highlights — one per line" value={exp.highlights.join('\n')} textarea
                      onChange={(v) => patch({ experience: draft.experience.map((x) => (x.id === exp.id ? { ...x, highlights: v.split('\n').filter((h) => h.trim()) } : x)) })} />
                    <BulletPolisherControls
                      highlights={exp.highlights}
                      onApply={(next) => patch({ experience: draft.experience.map((x) => (x.id === exp.id ? { ...x, highlights: next } : x)) })}
                    />
                  </div>
                </div>
              ))}
              <button
                data-testid="wizard-add-experience"
                onClick={() => patch({ experience: [...draft.experience, { id: `exp-${Date.now()}`, role: '', company: '', duration: '', highlights: [] }] })}
                className="text-xs font-medium text-[#0052CC] border border-[#0052CC] rounded-md px-3 py-1.5 bg-white hover:bg-[#EBF4FF]"
              >
                + Add experience entry
              </button>
            </Section>

            <Section title="Education" open={openSection === 'education'} onToggle={() => setOpenSection(openSection === 'education' ? '' : 'education')} needsReview={slotMissing('education')}>
              <Field label="Education" value={draft.education} missing={slotMissing('education')} onChange={(v) => patch({ education: v })} placeholder="BS Computer Science — MIT, 2019" />
            </Section>

            <div className="flex items-center justify-between pt-2">
              <span className="text-xs text-[#475569]">
                {ready ? 'All required fields complete' : `${missing.length} required field${missing.length === 1 ? '' : 's'} remaining: ${missing.slice(0, 2).join(', ')}${missing.length > 2 ? '…' : ''}`}
              </span>
              <button
                data-testid="onboarding-next"
                onClick={finish}
                disabled={!ready}
                className="px-8 py-2.5 rounded-md bg-[#0052CC] text-white text-sm font-semibold hover:bg-[#0747A6] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
              >
                Generate Resume Previews →
              </button>
            </div>
          </motion.div>
        )}
      </div>

      {/* Right column — live A4 preview; on phones it stacks below the form
          at natural width instead of crushing the layout into side-scroll */}
      <div className="w-full md:w-[420px] shrink-0 flex flex-col gap-2 overflow-hidden">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold text-[#0F172A]">Live Resume Preview</span>
          <span
            data-testid="extracted-fields-badge"
            className={`text-[10px] font-mono px-2 py-0.5 rounded-full ${extracted || completion.filledCount > 0 ? 'bg-[#ECFDF5] text-[#047857]' : 'bg-[#F1F3F5] text-[#475569]'}`}
          >
            {extracted ? 'Extracted fields' : 'Fields'} {completion.filledCount}/{completion.totalCount} matched
          </span>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto rounded-md border border-[#E2E8F0] bg-[#F1F3F5] p-3">
          <div className="mx-auto" style={{ width: 381, height: 539 }}>
            {completion.filledCount === 0 ? (
              <div className="w-full h-full rounded-md border border-dashed border-[#CBD5E1] bg-white flex flex-col items-center justify-center gap-2 text-center px-6">
                <div className="w-10 h-12 rounded border-2 border-dashed border-[#CBD5E1]" />
                <div className="text-xs font-medium text-[#475569]">Your resume preview builds here</div>
                <div className="text-[10px] text-[#94A3B8] leading-relaxed">Upload a resume or start typing — every field appears live, exactly as it will print.</div>
              </div>
            ) : (
              <div style={{ transform: 'scale(0.48)', transformOrigin: 'top left', width: 794, height: 1123 }} className="bg-white shadow-md">
                <ResumeSheetFrame profile={draft} design={design} />
              </div>
            )}
          </div>
        </div>
        <AnimatePresence>
          {draft.fullName && (
            <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-[10px] text-[#475569] text-center">
              Every edit on the left reflects here instantly — 794×1123px A4
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}

/* ---------- Zero-hallucination bullet polisher with Original/Enhanced diff toggle ---------- */
type BulletPolisherControlsProps = { highlights: string[]; onApply: (next: string[]) => void };
function BulletPolisherControls(props: BulletPolisherControlsProps) {
  const { highlights, onApply } = props;
  const [showDiff, setShowDiff] = useState(false);
  const results = useMemo(() => polishBullets(highlights.filter((h) => h.trim())), [highlights]);
  const changed = results.filter((r) => r.changed);
  if (!highlights.some((h) => h.trim())) return null;
  return (
    <div className="mt-1.5" data-testid="bullet-polisher">
      <div className="flex items-center gap-2">
        <button
          type="button"
          data-testid="bullet-polish-toggle"
          onClick={() => setShowDiff((v) => !v)}
          className="text-[10px] font-medium text-[#0052CC] hover:bg-[#EBF4FF] rounded px-1.5 py-0.5 border border-[#0052CC]/30"
        >
          {showDiff ? 'Hide diff' : `Polish bullets${changed.length ? ` (${changed.length} improvements)` : ''}`}
        </button>
        {changed.some((r) => r.metricPlaceholderAdded) && (
          <span className="text-[9px] text-[#B45309]">Zero-hallucination: missing numbers become [Add metric] placeholders — never invented</span>
        )}
      </div>
      {showDiff && (
        <div className="mt-2 rounded-md border border-[#E2E8F0] overflow-hidden">
          <div className="grid grid-cols-2 text-[9px] font-mono uppercase tracking-wider text-[#475569] bg-[#F8FAFC] border-b border-[#E2E8F0]">
            <span className="px-2 py-1">Original</span>
            <span className="px-2 py-1 border-l border-[#E2E8F0]">Enhanced</span>
          </div>
          {results.map((r, i) => (
            <div key={i} className={`grid grid-cols-2 text-[11px] leading-relaxed ${r.changed ? '' : 'opacity-50'}`} data-testid={`bullet-diff-row-${i}`}>
              <span className="px-2 py-1.5 text-[#475569] border-b border-[#F1F3F5]">{r.original}</span>
              <span className={`px-2 py-1.5 border-l border-b border-[#F1F3F5] ${r.changed ? 'text-[#0F172A] bg-[#F0F9FF]/40' : 'text-[#475569]'}`}>
                {r.enhanced}
                {r.metricPlaceholderAdded && <em className="block text-[9px] text-[#B45309] not-italic">metric placeholder added</em>}
              </span>
            </div>
          ))}
          {changed.length > 0 && (
            <div className="flex justify-end gap-2 px-2 py-1.5 bg-[#F8FAFC]">
              <button
                type="button"
                data-testid="bullet-polish-apply"
                onClick={() => {
                  onApply(results.map((r) => r.enhanced));
                  setShowDiff(false);
                }}
                className="text-[10px] font-semibold text-white bg-[#0052CC] hover:bg-[#0747A6] rounded px-2.5 py-1"
              >
                Apply enhanced bullets
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
