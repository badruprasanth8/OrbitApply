import { useState } from 'react';
import { Mail, Phone, MapPin, Check, ShieldAlert } from 'lucide-react';
import type { AccountItem, ResumeProfile } from '../types';
import { preflightChecks, preflightReady } from '../lib/journey';

const ICONS: Record<string, React.ReactNode> = {
  'email-session': <Mail size={15} strokeWidth={1.9} />,
  phone: <Phone size={15} strokeWidth={1.9} />,
  location: <MapPin size={15} strokeWidth={1.9} />,
};

export function PreFlightGate({
  accounts,
  profile,
  onConnectEmail,
  onUpdateProfile,
  children,
}: {
  accounts: AccountItem[];
  profile: ResumeProfile;
  onConnectEmail: () => void;
  onUpdateProfile: (patch: Partial<ResumeProfile>) => void;
  /** Rendered inside the gate — typically the launch button; receives `unlocked` via render prop. */
  children: (unlocked: boolean) => React.ReactNode;
}) {
  const [editingPhone, setEditingPhone] = useState(false);
  const [phoneDraft, setPhoneDraft] = useState(profile.phone);
  const [editingLocation, setEditingLocation] = useState(false);
  const [locationDraft, setLocationDraft] = useState(profile.location);

  const checks = preflightChecks(accounts, profile);
  const ready = preflightReady(checks);

  return (
    <div className="rounded-md border border-[#E2E8F0] bg-white" data-testid="preflight-gate">
      <div className="flex items-center gap-2 px-4 pt-3 pb-2">
        <ShieldAlert size={14} className={ready ? 'text-[#10B981]' : 'text-[#F59E0B]'} />
        <span className="text-xs font-semibold text-[#0F172A]">Pre-Flight Readiness</span>
        <span className="text-[10px] font-mono text-[#475569]">{checks.filter((c) => c.ok).length}/{checks.length} checks green</span>
      </div>
      <div className="px-4 pb-3 space-y-2">
        {checks.map((c) => (
          <div key={c.key} className="flex items-start gap-2.5" data-testid={`preflight-${c.key}`} data-ok={c.ok || undefined}>
            <span className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${c.ok ? 'bg-[#ECFDF5] text-[#10B981]' : 'bg-[#FFFBEB] text-[#F59E0B]'}`}>
              {c.ok ? <Check size={12} strokeWidth={2.6} /> : ICONS[c.key]}
            </span>
            <div className="flex-1 min-w-0">
              <div className="text-xs font-medium text-[#0F172A]">{c.label}</div>
              <div className="text-[11px] text-[#475569] leading-snug">{c.detail}</div>
              {!c.ok && c.key === 'email-session' && (
                <button
                  data-testid="preflight-connect-email"
                  onClick={onConnectEmail}
                  className="mt-1.5 px-3 py-1.5 rounded-md border border-[#0052CC] text-[#0052CC] bg-white text-[11px] font-medium hover:bg-[#EBF4FF]"
                >
                  Connect Gmail / Outlook
                </button>
              )}
              {!c.ok && c.key === 'phone' && (
                editingPhone ? (
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <input
                      data-testid="preflight-phone-input"
                      value={phoneDraft}
                      onChange={(e) => setPhoneDraft(e.target.value)}
                      placeholder="+1 555 010 2233"
                      className="w-44 rounded-md px-2.5 py-1.5 text-xs border border-[#E2E8F0] outline-none focus:shadow-[0_0_0_2px_#0052CC]"
                    />
                    <button
                      data-testid="preflight-phone-save"
                      onClick={() => {
                        onUpdateProfile({ phone: phoneDraft });
                        setEditingPhone(false);
                      }}
                      className="px-2.5 py-1.5 rounded-md bg-[#0052CC] text-white text-[11px] font-medium"
                    >
                      Save
                    </button>
                  </div>
                ) : (
                  <button
                    data-testid="preflight-confirm-phone"
                    onClick={() => setEditingPhone(true)}
                    className="mt-1.5 px-3 py-1.5 rounded-md border border-[#0052CC] text-[#0052CC] bg-white text-[11px] font-medium hover:bg-[#EBF4FF]"
                  >
                    Confirm Phone Number
                  </button>
                )
              )}
              {!c.ok && c.key === 'location' && (
                editingLocation ? (
                  <div className="mt-1.5 flex items-center gap-1.5">
                    <input
                      data-testid="preflight-location-input"
                      value={locationDraft}
                      onChange={(e) => setLocationDraft(e.target.value)}
                      placeholder="New York, NY"
                      className="w-44 rounded-md px-2.5 py-1.5 text-xs border border-[#E2E8F0] outline-none focus:shadow-[0_0_0_2px_#0052CC]"
                    />
                    <button
                      onClick={() => {
                        onUpdateProfile({ location: locationDraft });
                        setEditingLocation(false);
                      }}
                      className="px-2.5 py-1.5 rounded-md bg-[#0052CC] text-white text-[11px] font-medium"
                    >
                      Save
                    </button>
                  </div>
                ) : (
                  <button
                    data-testid="preflight-confirm-location"
                    onClick={() => setEditingLocation(true)}
                    className="mt-1.5 px-3 py-1.5 rounded-md border border-[#0052CC] text-[#0052CC] bg-white text-[11px] font-medium hover:bg-[#EBF4FF]"
                  >
                    Add Location
                  </button>
                )
              )}
            </div>
          </div>
        ))}
      </div>
      <div className="px-4 pb-3.5">{children(ready)}</div>
    </div>
  );
}
