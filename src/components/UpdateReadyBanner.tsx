import { useEffect, useState } from 'react';

interface DesktopBridge {
  onUpdateReady?: (cb: (payload: { version?: string }) => void) => (() => void) | undefined;
  applyUpdate?: () => void;
}

// desktop auto-update prompt. the download already happened in the background;
// the only decision left — restart now or later — belongs to the user, because
// an in-flight application run matters more than our release cadence.
export function UpdateReadyBanner() {
  const [version, setVersion] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    const bridge = (window as unknown as { orbitDesktop?: DesktopBridge }).orbitDesktop;
    if (!bridge?.onUpdateReady) return;
    const unsub = bridge.onUpdateReady((payload) => {
      setVersion(payload?.version ?? 'new');
      setDismissed(false);
    });
    return () => { unsub?.(); };
  }, []);

  if (!version || dismissed) return null;
  const apply = () => {
    const bridge = (window as unknown as { orbitDesktop?: DesktopBridge }).orbitDesktop;
    bridge?.applyUpdate?.();
  };

  return (
    <div
      data-testid="update-ready-banner"
      className="fixed top-14 left-1/2 -translate-x-1/2 z-[9998] flex items-center gap-3 px-4 py-2.5 rounded-xl bg-[#0F172A] text-white shadow-xl border border-white/10"
    >
      <span className="text-[12px]">
        Version {version} downloaded and ready — restart to apply. In-flight work is never interrupted.
      </span>
      <button
        onClick={apply}
        data-testid="update-apply"
        className="px-3 py-1 rounded-lg bg-emerald-500 text-[11px] font-semibold hover:bg-emerald-400"
      >
        Restart now
      </button>
      <button
        onClick={() => setDismissed(true)}
        data-testid="update-later"
        className="px-2 py-1 rounded-lg text-[11px] text-white/70 hover:text-white"
      >
        Later
      </button>
    </div>
  );
}
