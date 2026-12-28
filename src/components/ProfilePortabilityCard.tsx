import { useRef, useState } from 'react';
import { Download, Upload } from 'lucide-react';
import { ApiError, beginImportLock, clearImportLock, getState, putState } from '../lib/api';

/**
 * Export/import all locally saved profiles, applications and settings as one JSON file.
 * This is the migration + backup path for the local-first store: nothing leaves the
 * machine except the file the user explicitly downloads or picks.
 */
export function ProfilePortabilityCard({ notify }: { notify: (message: string) => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const exportAll = async () => {
    setBusy(true);
    try {
      const { state } = await getState();
      if (!state) { notify('Nothing saved yet — nothing to export'); return; }
      const payload = { app: 'resume-scan', version: 1, exportedAt: new Date().toISOString(), state };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `resume-scan-backup-${new Date().toISOString().slice(0, 10)}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
      notify('Backup exported');
    } catch {
      notify('Export failed');
    } finally {
      setBusy(false);
    }
  };

  const importAll = async (file: File) => {
    setBusy(true);
    try {
      const parsed = JSON.parse(await file.text());
      if (parsed?.app !== 'resume-scan' || typeof parsed.state !== 'object' || !parsed.state) {
        notify('That file is not a resume-scan backup');
        return;
      }
      const { state } = parsed;
      // Shape-check the backup before it replaces working data: a malformed entry
      // (e.g. a profile with a null name) crashes the workspace on next load.
      const validObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
      const idOk = (value: unknown) => validObject(value) && typeof value.id === 'string' && value.id.length > 0;
      // NamedProfile shape: { id, tabName, color, profile } — validate what the app actually writes.
      const profileOk = (value: unknown) => idOk(value) && typeof (value as Record<string, unknown>).tabName === 'string' && validObject((value as Record<string, unknown>).profile);
      const listsOk =
        (state.accounts === undefined || (Array.isArray(state.accounts) && state.accounts.every(idOk))) &&
        (state.profiles === undefined || (Array.isArray(state.profiles) && state.profiles.every(profileOk))) &&
        (state.applications === undefined || (Array.isArray(state.applications) && state.applications.every(idOk)));
      if (!listsOk) {
        notify('Backup file is corrupted or incompatible — nothing was imported');
        return;
      }
      // Lock out the debounced autosave and tab-hide flush: they still hold the
      // pre-import in-memory state and would overwrite the backup before reload.
      beginImportLock();
      await putState({
        accounts: state.accounts ?? [],
        profile: null,
        profiles: state.profiles ?? [],
        activeProfileId: state.activeProfileId ?? '',
        applications: state.applications ?? [],
        autoApplyConfig: state.autoApplyConfig,
      });
      notify('Backup imported — reloading');
      window.setTimeout(() => window.location.reload(), 900);
    } catch (err) {
      clearImportLock();
      // A quota rejection means the server refused the backup outright — say so
      // honestly instead of the generic invalid-file message (or worse, the
      // false success the silent local fallback used to produce).
      if (err instanceof ApiError && err.status === 413) {
        notify(`Import rejected — ${err.message}`);
      } else {
        notify('Import failed — invalid JSON file');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-5 border-t border-[#ECEFF3] pt-5">
      <h4 className="text-sm font-bold text-[#0F172A] mb-1.5">Backup &amp; move machines</h4>
      <p className="text-[13px] text-[#334155] leading-relaxed mb-3">
        Export every profile, application record and setting to one JSON file, or restore it on another machine.
      </p>
      <div className="flex gap-2">
        <button type="button" disabled={busy} onClick={() => void exportAll()}
          className="flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-50">
          <Download size={13} /> Export backup
        </button>
        <button type="button" disabled={busy} onClick={() => fileRef.current?.click()}
          className="flex items-center gap-1.5 rounded-lg border border-[#E2E8F0] px-3 py-1.5 text-xs font-semibold text-[#0F172A] hover:bg-[#F8FAFC] disabled:opacity-50">
          <Upload size={13} /> Import backup
        </button>
        <input ref={fileRef} type="file" accept=".json,application/json" className="sr-only"
          onChange={(event) => { const f = event.target.files?.[0]; if (f) void importAll(f); event.target.value = ''; }} />
      </div>
    </div>
  );
}
