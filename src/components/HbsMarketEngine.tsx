import { useMemo, useState } from 'react';
import { Copy, Check, FileCode2, Sparkles } from 'lucide-react';
import type { ResumeProfile } from '../types';
import { HBS_PRESETS, renderHbsPrompt, validateMarketJson, type ValidatedMarketJob } from '../lib/hbsEngine';

export function HbsMarketEngine({
  profile,
  onImport,
  onClose,
  notify,
}: {
  profile: ResumeProfile;
  onImport: (jobs: ValidatedMarketJob[]) => void;
  onClose: () => void;
  notify: (msg: string) => void;
}) {
  const [presetId, setPresetId] = useState(HBS_PRESETS[0].id);
  const preset = HBS_PRESETS.find((p) => p.id === presetId) ?? HBS_PRESETS[0];
  const [template, setTemplate] = useState<string | null>(null);
  const activeTemplate = template ?? preset.template;
  const rendered = useMemo(() => renderHbsPrompt(activeTemplate, profile), [activeTemplate, profile]);
  const [copied, setCopied] = useState(false);
  const [responseText, setResponseText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const selectPreset = (id: string) => {
    setPresetId(id);
    setTemplate(null);
    setError(null);
  };

  const copyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(rendered);
      setCopied(true);
      notify('Prompt copied — paste it into Google AI / Gemini / ChatGPT');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      notify('Clipboard blocked — select the prompt text manually');
    }
  };

  const runValidation = () => {
    const report = validateMarketJson(responseText);
    if (!report.valid) {
      setError(report.error ?? 'Invalid response');
      return;
    }
    onImport(report.jobs);
    notify(`Imported ${report.jobs.length} roles — ${report.stats.duplicates} dupes, ${report.stats.droppedInvalidUrl} bad URLs dropped`);
  };

  return (
    <div className="surface-card px-4 py-4 space-y-4" data-testid="hbs-import-panel">
      <div className="flex items-center gap-2">
        <FileCode2 size={15} className="text-[#0052CC]" />
        <span className="text-sm font-semibold text-[#0F172A]">Import Jobs from ChatGPT / Gemini</span>
        <span className="flex-1" />
        <button onClick={onClose} className="text-xs text-[#475569] hover:text-[#0F172A]">Close</button>
      </div>

      {/* presets */}
      <div className="flex items-center gap-2 flex-wrap">
        {HBS_PRESETS.map((p) => (
          <button
            key={p.id}
            data-testid={`hbs-preset-${p.id}`}
            onClick={() => selectPreset(p.id)}
            className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
              presetId === p.id && template === null ? 'bg-[#0052CC] text-white' : 'bg-white border border-[#E2E8F0] text-[#475569] hover:border-[#0052CC]/50'
            }`}
            title={p.description}
          >
            {p.name}
          </button>
        ))}
        <span className="text-[10px] text-[#475569]">variables fill automatically from your Knowledge Graph</span>
      </div>

      {/* editable template */}
      <div>
        <div className="text-[11px] font-medium text-[#475569] mb-1">1 · Edit the Handlebars template (optional)</div>
        <textarea
          data-testid="hbs-template-editor"
          rows={6}
          value={activeTemplate}
          onChange={(e) => setTemplate(e.target.value)}
          className="w-full rounded-md px-3 py-2 text-[11px] font-mono border border-[#E2E8F0] outline-none focus:shadow-[0_0_0_2px_#0052CC] bg-white resize-y"
        />
        <div className="flex gap-1.5 mt-1 flex-wrap">
          {['targetRoles', 'verifiedSkills', 'preferredLocations', 'workMode', 'experienceYears'].map((v) => (
            <span key={v} className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-[#EBF4FF] text-[#0052CC]">{`{{${v}}}`}</span>
          ))}
        </div>
      </div>

      {/* rendered prompt + copy */}
      <div>
        <div className="flex items-center justify-between mb-1">
          <span className="text-[11px] font-medium text-[#475569]">2 · Copy the rendered prompt into Google AI / Gemini / ChatGPT</span>
          <button
            data-testid="hbs-copy-prompt"
            onClick={() => void copyPrompt()}
            className="flex items-center gap-1 px-3 py-1.5 rounded-md border border-[#0052CC] text-[#0052CC] bg-white text-[11px] font-medium hover:bg-[#EBF4FF]"
          >
            {copied ? <Check size={11} /> : <Copy size={11} />} {copied ? 'Copied' : 'Copy prompt'}
          </button>
        </div>
        <div data-testid="hbs-rendered-prompt" className="rounded-md bg-[#F1F3F5] px-3 py-2 text-[11px] font-mono text-[#0F172A] whitespace-pre-wrap max-h-36 overflow-y-auto">{rendered}</div>
      </div>

      {/* paste response + validate */}
      <div>
        <div className="text-[11px] font-medium text-[#475569] mb-1">3 · Paste the AI's JSON response — strict validation runs before import</div>
        <textarea
          data-testid="hbs-import-textarea"
          rows={4}
          value={responseText}
          onChange={(e) => {
            setResponseText(e.target.value);
            setError(null);
          }}
          placeholder='[{"title": "Senior Engineer", "company": "Acme", "location": "Bengaluru", "applyUrl": "https://boards.greenhouse.io/…", "requiredSkills": ["…"]}]'
          className="w-full rounded-md px-3 py-2 text-xs font-mono border border-[#E2E8F0] outline-none focus:shadow-[0_0_0_2px_#0052CC] bg-white resize-y"
        />
        {error && (
          <div className="mt-1.5 flex items-start gap-1.5 text-[11px] text-[#BE123C] bg-[#FEF2F2] rounded-md px-2.5 py-1.5" data-testid="hbs-import-error">
            <span className="w-1.5 h-1.5 rounded-full bg-[#EF4444] mt-1 shrink-0" /> {error}
          </div>
        )}
        <div className="flex items-center gap-2 mt-2">
          <button
            data-testid="hbs-import-validate"
            onClick={runValidation}
            className="flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#0052CC] text-white text-xs font-semibold hover:bg-[#0747A6]"
          >
            <Sparkles size={12} /> Validate & Import
          </button>
          <span className="text-[10px] text-[#475569]">markdown fences stripped · https applyUrl required · deduped · portal auto-detected · instant WASM scoring</span>
        </div>
      </div>
    </div>
  );
}
