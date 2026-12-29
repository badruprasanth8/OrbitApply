import { useEffect, useRef, useState } from 'react';
import { Bell } from 'lucide-react';

// in-app notification center: the persistent record behind browser pings.
// reads the activity timeline — the same honest event log the workspace
// already maintains — and tracks a last-seen timestamp locally so the badge
// count means "things happened you have not looked at yet", never an
// invented number. no separate notification infrastructure to drift from
// reality: if it is not in the activity log, it did not happen.

type ActivityEvent = {
  id?: string;
  sessionEvent?: boolean;
  type?: string;
  jobTitle?: string;
  company?: string;
  status?: string;
  timestamp?: string;
  detail?: string;
};

const SEEN_KEY = 'resume-scan-notifications-seen';

export default function NotificationBell() {
  const [open, setOpen] = useState(false);
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [unseen, setUnseen] = useState(0);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const r = await fetch('/api/activity?pageSize=15');
        if (!r.ok) return;
        const d = await r.json();
        if (cancelled) return;
        const items: ActivityEvent[] = Array.isArray(d.events) ? d.events : [];
        setEvents(items);
        const seen = Number(localStorage.getItem(SEEN_KEY) ?? 0);
        setUnseen(items.filter((e) => {
          const t = Date.parse(String(e.timestamp ?? ''));
          return !Number.isNaN(t) && t > seen;
        }).length);
      } catch { /* panel is best-effort; the timeline surface is canonical */ }
    };
    void load();
    const t = window.setInterval(() => void load(), 30000);
    return () => { cancelled = true; window.clearInterval(t); };
  }, []);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);

  const markSeen = () => {
    localStorage.setItem(SEEN_KEY, String(Date.now()));
    setUnseen(0);
  };

  const label = (e: ActivityEvent): string => {
    const what = e.jobTitle && e.company ? `${e.jobTitle} — ${e.company}` : e.jobTitle || e.company || '';
    const kind = e.sessionEvent ? String(e.type ?? 'session').replace(/_/g, ' ').toLowerCase() : String(e.status ?? e.type ?? 'event');
    return what ? `${kind}: ${what}` : kind;
  };

  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => { setOpen((o) => !o); if (!open) markSeen(); }}
        data-testid="notification-bell"
        className="w-8 h-8 rounded-lg text-[#475569] hover:bg-[#F1F5F9] hover:text-[#0F172A] flex items-center justify-center transition-colors relative"
        title="Notifications — what happened while you were away"
      >
        <Bell size={15} />
        {unseen > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[15px] h-[15px] px-0.5 rounded-full bg-[#2563EB] text-white text-[9px] font-bold flex items-center justify-center" data-testid="notification-badge">
            {unseen > 9 ? '9+' : unseen}
          </span>
        )}
      </button>
      {open && (
        <div className="absolute right-0 top-10 w-80 max-h-96 overflow-y-auto bg-white border border-[#E2E8F0] rounded-xl shadow-lg z-50" data-testid="notification-panel">
          <div className="px-3 py-2 border-b border-[#F1F5F9] text-xs font-semibold text-[#0F172A]">Recent activity</div>
          {events.length === 0 ? (
            <div className="px-3 py-4 text-xs text-[#64748B]">Nothing yet — applications and scan activity will appear here.</div>
          ) : (
            events.map((e, i) => (
              <div key={e.id ?? i} className="px-3 py-2 border-b border-[#F8FAFC] last:border-0">
                <div className="text-xs text-[#0F172A] leading-snug">{label(e)}</div>
                <div className="text-[10px] text-[#94A3B8] mt-0.5">
                  {e.timestamp ? new Date(e.timestamp).toLocaleString() : ''}
                  {e.detail ? ` — ${String(e.detail).slice(0, 80)}` : ''}
                </div>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
