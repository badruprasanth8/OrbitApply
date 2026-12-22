import { useEffect, useMemo, useRef, useState } from 'react';
import { KeyRound, RefreshCw, RotateCcw, Loader2, MailPlus } from 'lucide-react';

export interface OtpStateInfo {
  status: 'WAITING_FOR_OTP' | 'OTP_INVALID';
  companyName: string;
  portalFamily: string;
  maskedEmail: string;
  expiresAt: number;
  resendCount: number;
  invalidReason: string | null;
}

interface Props {
  workflowId: string;
  jobTitle: string;
  company: string;
  otpState?: OtpStateInfo | null;
  fallbackEmail?: string;
  onAction: (workflowId: string, action: { type: 'SUBMIT_CODE'; code: string } | { type: 'RESEND_OTP' } | { type: 'RESTART_STEP' }) => Promise<{ ok: boolean; rejected?: boolean; reason?: string; error?: string }>;
}

function useCountdown(expiresAt?: number) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  const remainingMs = Math.max(0, (expiresAt ?? 0) - now);
  const totalSec = Math.floor(remainingMs / 1000);
  return {
    expired: remainingMs <= 0,
    label: `${String(Math.floor(totalSec / 60)).padStart(2, '0')}:${String(totalSec % 60).padStart(2, '0')}`,
  };
}

export function OtpActionCard({ workflowId, jobTitle, company, otpState, fallbackEmail, onAction }: Props) {
  const [digits, setDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [busy, setBusy] = useState<'verify' | 'resend' | 'restart' | 'update-contact' | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const inputsRef = useRef<Array<HTMLInputElement | null>>([]);
  const { expired, label } = useCountdown(otpState?.expiresAt);

  const invalid = otpState?.status === 'OTP_INVALID' ? otpState.invalidReason : null;
  const email = otpState?.maskedEmail || fallbackEmail || '';
  const resendCount = otpState?.resendCount ?? 0;
  const resendsLeft = Math.max(0, 3 - resendCount);

  const alertReason = useMemo(() => {
    if (invalid) return invalid;
    if (expired) return 'verification code expired — resend a fresh code or restart the process';
    return null;
  }, [invalid, expired]);

  const submit = async (code: string) => {
    if (busy || code.length < 4) return;
    setBusy('verify');
    setLocalError(null);
    try {
      const res = await onAction(workflowId, { type: 'SUBMIT_CODE', code });
      if (!res.ok && res.rejected) {
        setDigits(['', '', '', '', '', '']);
        inputsRef.current[0]?.focus();
      } else if (!res.ok) {
        setLocalError(res.error ?? 'verification failed');
      } else {
        setDigits(['', '', '', '', '', '']);
      }
    } finally {
      setBusy(null);
    }
  };

  const setDigit = (i: number, v: string) => {
    const clean = v.replace(/\D/g, '');
    if (!clean) {
      setDigits((d) => d.map((x, xi) => (xi === i ? '' : x)));
      return;
    }
    // handle paste-style multi-char entry into any box
    if (clean.length > 1) {
      const arr = clean.slice(0, 6).split('');
      const next = ['', '', '', '', '', ''].map((_, xi) => arr[xi] ?? '');
      setDigits(next);
      if (clean.length >= 6) void submit(next.join(''));
      else inputsRef.current[Math.min(5, clean.length)]?.focus();
      return;
    }
    setDigits((d) => {
      const next = d.map((x, xi) => (xi === i ? clean : x));
      if (i === 5 && next.every((c) => c)) {
        void submit(next.join(''));
      }
      return next;
    });
    if (i < 5) inputsRef.current[i + 1]?.focus();
  };

  const onKey = (i: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[i] && i > 0) {
      inputsRef.current[i - 1]?.focus();
      setDigits((d) => d.map((x, xi) => (xi === i - 1 ? '' : x)));
    }
  };

  const onPaste = (e: React.ClipboardEvent) => {
    const text = e.clipboardData.getData('text').replace(/\D/g, '');
    if (text.length >= 4) {
      e.preventDefault();
      const arr = text.slice(0, 6).split('');
      const next = ['', '', '', '', '', ''].map((_, xi) => arr[xi] ?? '');
      setDigits(next);
      if (next.every((c) => c)) void submit(next.join(''));
    }
  };

  const resend = async () => {
    if (busy) return;
    setBusy('resend');
    setLocalError(null);
    try {
      const res = await onAction(workflowId, { type: 'RESEND_OTP' });
      if (!res.ok) setLocalError(res.error ?? 'resend failed');
    } finally {
      setBusy(null);
    }
  };

  const updateContact = async () => {
    if (busy) return;
    setBusy('update-contact');
    setLocalError(null);
    setDigits(['', '', '', '', '', '']);
    try {
      const res = await fetch(`/api/workflows/${workflowId}/update-contact`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) setLocalError(data.error ?? 'contact update failed');
    } catch {
      setLocalError('contact update failed');
    } finally {
      setBusy(null);
    }
  };

  const restart = async () => {
    if (busy) return;
    setBusy('restart');
    setLocalError(null);
    setDigits(['', '', '', '', '', '']);
    try {
      const res = await onAction(workflowId, { type: 'RESTART_STEP' });
      if (!res.ok) setLocalError(res.error ?? 'restart failed');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="rounded-lg border border-[#E2E8F0] bg-white p-5 shadow-[0_1px_2px_rgba(16,24,40,0.04),0_8px_24px_-4px_rgba(16,24,40,0.05)]" data-testid={`otp-card-${workflowId}`}>
      {/* header */}
      <div className="flex items-center gap-2.5 flex-wrap">
        <span className="w-2.5 h-2.5 rounded-full bg-[#F59E0B] animate-pulse shrink-0" />
        <span className="text-sm font-semibold text-[#0F172A]">
          Action Needed: Enter OTP for {otpState?.companyName || company}
        </span>
        <span className="px-1.5 py-0.5 rounded bg-[#F1F3F5] text-[10px] font-mono text-[#475569]">{otpState?.portalFamily || 'ATS'}</span>
        <span className="flex-1" />
        <span className={`font-mono text-sm font-bold tabular-nums ${expired ? 'text-[#EF4444]' : 'text-[#D97706]'}`} data-testid="otp-countdown">
          {label}
        </span>
      </div>

      {/* alert banner */}
      {alertReason && (
        <div className="mt-3 flex items-start gap-2 rounded-md bg-[#FEF2F2] border border-[#EF4444]/20 px-3 py-2" data-testid="otp-alert">
          <span className="w-1.5 h-1.5 rounded-full bg-[#EF4444] mt-1.5 shrink-0" />
          <span className="text-xs text-[#BE123C]">{alertReason}</span>
        </div>
      )}
      {localError && (
        <div className="mt-3 rounded-md bg-[#FEF2F2] px-3 py-2 text-xs text-[#BE123C]">{localError}</div>
      )}

      {/* body: segmented input + verify */}
      <div className="mt-4 flex items-center gap-3 flex-wrap">
        <div className="flex items-center gap-1.5" onPaste={onPaste}>
          {digits.map((d, i) => (
            <input
              key={i}
              ref={(el) => { inputsRef.current[i] = el; }}
              data-testid={`otp-digit-${i}`}
              value={d}
              inputMode="numeric"
              maxLength={6}
              onChange={(e) => setDigit(i, e.target.value)}
              onKeyDown={(e) => onKey(i, e)}
              className="w-9 h-11 rounded-md border border-[#E2E8F0] bg-white text-center text-lg font-mono font-bold text-[#0F172A] outline-none focus:border-[#0052CC] focus:shadow-[0_0_0_2px_rgba(0,102,204,0.15)] transition-all"
            />
          ))}
        </div>
        <button
          data-testid="otp-verify-submit"
          onClick={() => void submit(digits.join(''))}
          disabled={busy !== null || digits.join('').length < 6}
          className="flex items-center gap-1.5 px-4 py-2.5 rounded-md bg-[#0052CC] text-white text-xs font-semibold hover:bg-[#0747A6] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          {busy === 'verify' ? <Loader2 size={12} className="animate-spin" /> : <KeyRound size={12} />}
          Verify &amp; Submit
        </button>
      </div>
      <div className="mt-2 text-[11px] text-[#475569]">
        Sent to {email} · Waiting for your input (or auto-fetch if inbox connected)
      </div>

      {/* footer recovery actions */}
      <div className="mt-4 pt-3 border-t border-[#F1F3F5] flex items-center gap-2 flex-wrap">
        <button
          data-testid="otp-resend"
          onClick={() => void resend()}
          disabled={busy !== null || resendsLeft === 0}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#0052CC] text-[#0052CC] bg-white text-xs font-medium hover:bg-[#EBF4FF] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          {busy === 'resend' ? <Loader2 size={11} className="animate-spin" /> : <RefreshCw size={11} />}
          Resend OTP
          <span className="font-mono text-[10px] text-[#475569]">{resendCount}/3</span>
        </button>
        <button
          data-testid="otp-update-contact"
          onClick={() => void updateContact()}
          disabled={busy !== null}
          title="Rebind this run to your active profile's latest email & phone, then resend a fresh OTP to the new inbox"
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#E2E8F0] text-[#0052CC] bg-white text-xs font-medium hover:bg-[#EBF4FF] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          {busy === 'update-contact' ? <Loader2 size={11} className="animate-spin" /> : <MailPlus size={11} />}
          Update Email &amp; Resend OTP
        </button>
        <button
          data-testid="otp-restart"
          onClick={() => void restart()}
          disabled={busy !== null}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#E2E8F0] text-[#475569] bg-white text-xs font-medium hover:bg-[#F8FAFC] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
        >
          {busy === 'restart' ? <Loader2 size={11} className="animate-spin" /> : <RotateCcw size={11} />}
          Restart Process
        </button>
        {resendsLeft === 0 && (
          <span className="text-[10px] text-[#D97706]">resend limit reached — restart for a fresh OTP session</span>
        )}
      </div>
      <div className="sr-only">{jobTitle}</div>
    </div>
  );
}
