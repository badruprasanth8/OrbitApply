import { useState } from 'react';
import { Trash2, AlertTriangle, Loader2, Mic } from 'lucide-react';
import { deleteCachedVoiceModel } from '../services/localVoiceEngine';

type PurgeAction = {
  id: string;
  label: string;
  description: string;
  endpoint: string;
  confirmText: string;
  testid: string;
};

const ACTIONS: PurgeAction[] = [
  {
    id: 'sandbox',
    label: 'Purge Test & Sandbox Data',
    description: 'Deletes practice-run credentials (@temp.resume-scan.local), sandbox application rows, and test workflow artifacts. Your real profiles, real applications, and saved answers are never touched.',
    endpoint: '/api/system/purge-sandbox',
    confirmText: 'Purge all test and sandbox data? Real profiles, real applications, and saved screening answers will be kept.',
    testid: 'purge-sandbox-btn',
  },
  {
    id: 'applications',
    label: 'Clear All Application History',
    description: 'Clears every application tracker row and cached tailored resume PDFs — a fresh start. Your profile and saved answers stay.',
    endpoint: '/api/system/purge-applications',
    confirmText: 'Clear ALL application history and cached tailored PDFs? This cannot be undone.',
    testid: 'purge-applications-btn',
  },
  {
    id: 'qa-memory',
    label: 'Reset Screening Q&A Memory',
    description: 'Wipes every saved screening answer — useful if you switch career tracks. Future forms will ask you again.',
    endpoint: '/api/qa-memory/clear',
    confirmText: 'Delete ALL saved screening answers? Auto-fill will no longer reuse them.',
    testid: 'purge-qa-btn',
  },
];

/**
 * Data & Purge Controls — confirmation-guarded, self-service cleanup.
 * Every action posts to an honest backend endpoint that reports what it deleted.
 */
export function DataPurgeControls({ notify }: { notify: (msg: string) => void }) {
  const [running, setRunning] = useState<string | null>(null);

  const runVoiceDelete = async () => {
    if (!window.confirm('Delete the cached offline voice model (~39 MB)? It will re-download only if you use voice dictation again.')) return;
    setRunning('voice-model');
    try {
      const { cachesDeleted } = await deleteCachedVoiceModel();
      notify(cachesDeleted > 0 ? `Voice model cache deleted — reclaimed offline model storage (${cachesDeleted} cache${cachesDeleted === 1 ? '' : 's'} cleared)` : 'Voice model cache deleted — no cached model found (already clean)');
    } catch {
      notify('Voice model cache delete failed in this browser');
    } finally {
      setRunning(null);
    }
  };

  const run = async (action: PurgeAction) => {
    if (!window.confirm(action.confirmText)) return;
    setRunning(action.id);
    try {
      // the user already confirmed via window.confirm above — the token proves
      // to the server that a human-reviewed click preceded this destructive call
      const res = await fetch(action.endpoint, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ confirm: 'PURGE' }) });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        notify(`${action.label} failed: ${data?.error ?? res.status}`);
        return;
      }
      const parts: string[] = [];
      if (typeof data.credentialsPurged === 'number' && data.credentialsPurged > 0) parts.push(`${data.credentialsPurged} credentials`);
      if (typeof data.applicationsPurged === 'number') parts.push(`${data.applicationsPurged} application rows`);
      if (typeof data.snapshotsPurged === 'number' && data.snapshotsPurged > 0) parts.push(`${data.snapshotsPurged} timeline events`);
      if (typeof data.pdfsPurged === 'number' && data.pdfsPurged > 0) parts.push(`${data.pdfsPurged} cached PDFs`);
      if (typeof data.purged === 'number') parts.push(`${data.purged} saved answers`);
      // application history is partly client-side: pipeline outcomes, score
      // snapshots and absence tracking are application-derived memories that
      // must die with the history they describe — a fresh start that keeps
      // them isn't one (the fit gate would keep citing a deleted past).
      if (action.id === 'applications') {
        for (const key of ['orbit-pipeline-stages', 'orbit-pipeline-scores', 'resume-scan-scan-absence']) {
          try { localStorage.removeItem(key); } catch { /* storage unavailable */ }
        }
      }
      notify(`${action.label} complete — removed ${parts.length > 0 ? parts.join(', ') : 'nothing (already clean)'}`);
    } catch {
      notify(`${action.label} failed — server unreachable`);
    } finally {
      setRunning(null);
    }
  };

  return (
    <div data-testid="data-purge-controls" className="surface-card p-5 space-y-3">
      <div className="flex items-center gap-2.5">
        <span className="w-8 h-8 rounded-lg bg-[#FEF2F2] text-[#991B1B] flex items-center justify-center shrink-0">
          <Trash2 size={15} />
        </span>
        <div className="flex-1 min-w-0">
          <div className="text-sm font-semibold text-[#0F172A]">Data & Purge Controls</div>
          <div className="text-[11px] text-[#475569]">Self-service cleanup — every action asks before deleting, and reports exactly what was removed.</div>
        </div>
      </div>
      <div className="space-y-2.5">
        {ACTIONS.map((action) => (
          <div key={action.id} className="rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-3 flex items-start gap-3">
            <div className="flex-1 min-w-0">
              <div className="text-[13px] font-semibold text-[#0F172A]">{action.label}</div>
              <div className="text-[11px] text-[#64748B] leading-relaxed mt-0.5">{action.description}</div>
            </div>
            <button
              data-testid={action.testid}
              onClick={() => void run(action)}
              disabled={running !== null}
              className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#FECACA] text-[#991B1B] text-xs font-medium hover:bg-[#FEF2F2] transition-colors disabled:opacity-40"
            >
              {running === action.id ? <Loader2 size={12} className="animate-spin" /> : <AlertTriangle size={12} />}
              {running === action.id ? 'Working…' : 'Run'}
            </button>
          </div>
        ))}
        {/* client-side: offline voice model cache — no server round-trip,
            the ~39 MB lives in this browser's CacheStorage/IndexedDB */}
        <div className="rounded-lg border border-[#E2E8F0] bg-white px-3.5 py-3 flex items-start gap-3">
          <div className="flex-1 min-w-0">
            <div className="text-[13px] font-semibold text-[#0F172A] flex items-center gap-1.5">
              <Mic size={13} className="text-[#475569]" /> Delete Cached Voice Model
            </div>
            <div className="text-[11px] text-[#64748B] leading-relaxed mt-0.5">
              Removes the offline Whisper speech model (~39 MB) downloaded for AI Editor voice dictation. It re-downloads only if you click the microphone again.
            </div>
          </div>
          <button
            data-testid="purge-voice-model-btn"
            onClick={() => void runVoiceDelete()}
            disabled={running !== null}
            className="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#FECACA] text-[#991B1B] text-xs font-medium hover:bg-[#FEF2F2] transition-colors disabled:opacity-40"
          >
            {running === 'voice-model' ? <Loader2 size={12} className="animate-spin" /> : <AlertTriangle size={12} />}
            {running === 'voice-model' ? 'Working…' : 'Run'}
          </button>
        </div>
      </div>
    </div>
  );
}
