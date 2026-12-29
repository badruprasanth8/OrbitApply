import { useState } from 'react';
import { Mail, Phone, MapPin, Clock, IndianRupee, FileCheck, Check } from 'lucide-react';
import type { ResumeProfile } from '../types';

/**
 * Profiles › Email, Phone & Saved Answers — plain-English single-card setup
 * for everything application forms will ask. Every value feeds the verified
 * career evidence graph; nothing here is ever invented.
 */
export function ContactAnswersCard({
  profile,
  onChangeProfile,
  notify,
}: {
  profile: ResumeProfile;
  onChangeProfile: (p: ResumeProfile) => void;
  notify: (msg: string) => void;
}) {
  const ext = profile as ResumeProfile & {
    noticePeriod?: string;
    expectedCtc?: string;
    currentCtc?: string;
    workAuthorization?: string;
    preferredLocations?: string[];
  };
  void notify; // reserved for future connect-email actions
  const [saved, setSaved] = useState(false);

  const patch = (partial: Partial<typeof ext>) => {
    onChangeProfile({ ...profile, ...partial });
    setSaved(true);
    window.setTimeout(() => setSaved(false), 1500);
  };

  const field = (
    icon: typeof Mail,
    label: string,
    value: string,
    key: keyof typeof ext,
    placeholder: string,
    hint?: string,
  ) => (
    <label className="block" data-testid={`contact-field-${String(key)}`}>
      <span className="flex items-center gap-1.5 text-xs font-medium text-[#334155] mb-1">
        {(() => { const Icon = icon; return <Icon size={12} className="text-[#64748B]" />; })()}
        {label}
      </span>
      <input
        className="flow-input w-full px-3 py-2 text-sm tabular-nums"
        value={value}
        placeholder={placeholder}
        onChange={(e) => patch({ [key]: e.target.value } as Partial<typeof ext>)}
      />
      {hint && <span className="block text-[11px] text-[#64748B] mt-1">{hint}</span>}
    </label>
  );

  return (
    <div className="max-w-[720px] mx-auto" data-testid="contact-answers-card">
      <div className="surface-card p-6 space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-[#0F172A]">Email, Phone &amp; Saved Answers</h3>
            <p className="text-xs text-[#64748B] mt-0.5">Application forms ask the same questions every time — answer once, reuse everywhere.</p>
          </div>
          {saved && (
            <span className="flex items-center gap-1 text-xs text-emerald-700 font-medium">
              <Check size={12} /> Saved
            </span>
          )}
        </div>

        <div className="flex flex-col sm:grid sm:grid-cols-2 gap-4">
          {field(Mail, 'Application email', ext.email ?? '', 'email', 'you@gmail.com', 'Verification codes from employers arrive here.')}
          {field(Phone, 'Phone (with country code)', ext.phone ?? '', 'phone', '+91 98765 43210')}
          {field(MapPin, 'Current location', ext.location ?? '', 'location', 'Bengaluru, Karnataka, India')}
          {field(Clock, 'Notice period', ext.noticePeriod ?? '', 'noticePeriod', 'e.g. 30 days / Immediate', 'A very common India-specific screening question.')}
          {field(IndianRupee, 'Current CTC', ext.currentCtc ?? '', 'currentCtc', 'e.g. ₹6,00,000 per year')}
          {field(IndianRupee, 'Expected CTC', ext.expectedCtc ?? '', 'expectedCtc', 'e.g. ₹8,00,000 per year')}
        </div>

        {field(FileCheck, 'Work authorization', ext.workAuthorization ?? '', 'workAuthorization', 'e.g. Indian citizen — no sponsorship needed')}

        <div className="rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3">
          <div className="text-xs font-semibold text-[#0F172A] mb-1">Target locations</div>
          <div className="flex flex-wrap gap-1.5">
            {(ext.preferredLocations ?? []).length === 0 && (
              <span className="text-xs text-[#64748B]">None yet — search and pick them in Jobs.</span>
            )}
            {(ext.preferredLocations ?? []).map((loc) => (
              <span key={loc} className="badge badge-blue">{loc}</span>
            ))}
          </div>
        </div>

        <p className="text-[11px] text-[#64748B] leading-relaxed">
          Saved answers are matched to screening questions semantically. When a question is genuinely new, the application pauses and asks you — nothing is ever guessed.
        </p>
      </div>
    </div>
  );
}
