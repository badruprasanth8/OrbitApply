import { useEffect, useState } from 'react';

declare const __APP_VERSION__: string;
const BUILD_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '';

// version-skew detector — production-verified bug class: users keep this app
// open in long-lived tabs for days while deploys roll underneath them, and a
// stale bundle silently runs obsolete logic (the fit-gate dead-click incident
// was a stale tab, not a code bug). poll the server's version; when it moves
// ahead of the bundle this tab was built from, say so and offer the reload.
// never auto-reload: the user may be mid-tailor or mid-scan and losing that
// state unprompted is worse than running one version behind for a minute.
export default function VersionSkewBanner() {
  const [skewed, setSkewed] = useState<string | null>(null);
  useEffect(() => {
    if (!BUILD_VERSION) return;
    let alive = true;
    const check = async () => {
      try {
        const res = await fetch('/api/config/platform', { credentials: 'include' });
        if (!res.ok) return;
        const body = await res.json();
        const server = typeof body?.appVersion === 'string' ? body.appVersion : null;
        if (alive && server && server !== BUILD_VERSION) setSkewed(server);
      } catch { /* unreachable backend already surfaces through the offline banner */ }
    };
    void check();
    const interval = setInterval(() => void check(), 5 * 60 * 1000);
    const onFocus = () => void check();
    window.addEventListener('focus', onFocus);
    return () => { alive = false; clearInterval(interval); window.removeEventListener('focus', onFocus); };
  }, []);
  if (!skewed) return null;
  return (
    <div
      data-testid="version-skew-banner"
      className="fixed bottom-4 right-4 z-[70] flex items-center gap-3 rounded-lg bg-[#0F172A] px-4 py-2.5 text-sm text-white shadow-xl"
    >
      <span>A new version ({skewed}) is live — this tab is running an older build.</span>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="rounded-md bg-white px-2.5 py-1 text-xs font-semibold text-[#0F172A] hover:bg-slate-200"
      >
        Reload
      </button>
      <button
        type="button"
        aria-label="Dismiss"
        onClick={() => setSkewed(null)}
        className="text-slate-400 hover:text-white"
      >
        ✕
      </button>
    </div>
  );
}
