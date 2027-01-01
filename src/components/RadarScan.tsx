import { useMemo } from 'react';

/** Radar-style scan visualization — the market scan rendered as what it is:
 *  a sweep across employer/sourcespace, contacts lighting up as the scan
 *  fans out. Pure SVG + CSS, no canvas, no deps. Blips are deterministic per
 *  index (no jitter between renders — a scan is measurement, not noise).
 *  Honors prefers-reduced-motion: the sweep freezes, blips still appear. */

interface Blip {
  x: number;
  y: number;
  appearAt: number; // scan progress % at which this contact surfaces
  strong: boolean;
}

function blips(): Blip[] {
  // deterministic pseudo-random scatter inside the radar disc — seeded by
  // index so re-renders don't re-roll the sky
  const out: Blip[] = [];
  let seed = 42;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  for (let i = 0; i < 14; i++) {
    const angle = rand() * Math.PI * 2;
    const radius = 18 + rand() * 68; // keep inside the outer ring (r=90 viewbox units)
    out.push({
      x: 100 + Math.cos(angle) * radius,
      y: 100 + Math.sin(angle) * radius,
      appearAt: 6 + i * 6.5,
      strong: rand() > 0.6,
    });
  }
  return out;
}

export function RadarScan({ progress, className = '' }: { progress: number; className?: string }) {
  const contacts = useMemo(blips, []);
  return (
    <div className={`relative ${className}`} data-testid="radar-scan" aria-hidden="true">
      <svg viewBox="0 0 200 200" className="w-full h-full">
        <defs>
          <radialGradient id="radar-fade" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#0052CC" stopOpacity="0.10" />
            <stop offset="100%" stopColor="#0052CC" stopOpacity="0.02" />
          </radialGradient>
          <linearGradient id="radar-sweep" x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#0052CC" stopOpacity="0" />
            <stop offset="100%" stopColor="#0052CC" stopOpacity="0.55" />
          </linearGradient>
        </defs>

        {/* disc + range rings */}
        <circle cx="100" cy="100" r="90" fill="url(#radar-fade)" stroke="#0052CC" strokeOpacity="0.35" strokeWidth="1" />
        <circle cx="100" cy="100" r="60" fill="none" stroke="#0052CC" strokeOpacity="0.18" strokeWidth="0.75" />
        <circle cx="100" cy="100" r="30" fill="none" stroke="#0052CC" strokeOpacity="0.18" strokeWidth="0.75" />
        {/* crosshair */}
        <line x1="100" y1="10" x2="100" y2="190" stroke="#0052CC" strokeOpacity="0.12" strokeWidth="0.5" />
        <line x1="10" y1="100" x2="190" y2="100" stroke="#0052CC" strokeOpacity="0.12" strokeWidth="0.5" />

        {/* sweep beam — a rotating wedge trailing the leading edge */}
        <g className="radar-sweep-rotor" style={{ transformOrigin: '100px 100px' }}>
          <path d="M 100 100 L 100 10 A 90 90 0 0 1 145 22 Z" fill="url(#radar-sweep)" opacity="0.7" />
          <line x1="100" y1="100" x2="100" y2="10" stroke="#3385FF" strokeWidth="1.5" strokeOpacity="0.9" />
        </g>

        {/* contacts — appear as progress passes their threshold, then pulse once */}
        {contacts.map((b, i) => {
          const visible = progress >= b.appearAt;
          if (!visible) return null;
          return (
            <g key={i} className="radar-blip">
              <circle cx={b.x} cy={b.y} r={b.strong ? 3.4 : 2.2} fill={b.strong ? '#10B981' : '#3385FF'} />
              <circle cx={b.x} cy={b.y} r={b.strong ? 3.4 : 2.2} fill="none" stroke={b.strong ? '#10B981' : '#3385FF'} strokeWidth="1" className="radar-blip-ping" />
            </g>
          );
        })}

        {/* the user — center of their own market sweep */}
        <circle cx="100" cy="100" r="3.5" fill="#0052CC" />
        <circle cx="100" cy="100" r="7" fill="none" stroke="#0052CC" strokeOpacity="0.4" strokeWidth="1" className="radar-center-pulse" />
      </svg>

      <style>{`
        .radar-sweep-rotor { animation: radar-spin 3.2s linear infinite; }
        @keyframes radar-spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
        .radar-blip { animation: radar-blip-in 0.45s ease-out; }
        @keyframes radar-blip-in { from { opacity: 0; transform: scale(0.4); } to { opacity: 1; transform: scale(1); } }
        .radar-blip-ping { animation: radar-ping 2.6s ease-out infinite; transform-origin: center; transform-box: fill-box; }
        @keyframes radar-ping { 0% { transform: scale(1); opacity: 0.8; } 100% { transform: scale(3.2); opacity: 0; } }
        .radar-center-pulse { animation: radar-ping 2s ease-out infinite; transform-origin: center; transform-box: fill-box; }
        @media (prefers-reduced-motion: reduce) {
          .radar-sweep-rotor, .radar-blip, .radar-blip-ping, .radar-center-pulse { animation: none; }
        }
      `}</style>
    </div>
  );
}
