import { useEffect, useRef, useState } from 'react';
import createGlobe from 'cobe';
import { MapPin } from 'lucide-react';
import { HIRING_HUBS, REMOTE_OPTIONS, WORK_MODES } from '../lib/hiringHubs';

/**
 * Interactive 3D globe location picker — light-mode dot-matrix globe (cobe /
 * WebGL) with pulsing beacons at key hiring hubs. Clicking a beacon (or its
 * chip) toggles the city in the active selection and rotates the globe to it.
 *
 * Beacon click detection uses the exact rotation matrix from cobe's fragment
 * shader (extracted from dist): marker world pos rotated by L(theta, phi),
 * orthographic projection onto the 0.8-radius screen sphere.
 */

function rotationMat(theta: number, phi: number) {
  // cobe shader: L(a=theta, b=phi), columns as in the GLSL mat3 constructor
  const c = Math.cos(theta), d = Math.cos(phi), e = Math.sin(theta), f = Math.sin(phi);
  return [
    [d, f * e, -f * c],
    [0, c, e],
    [f, -d * e, d * c],
  ];
}

function markerWorld(latDeg: number, lonDeg: number): [number, number, number] {
  const lat = (latDeg * Math.PI) / 180;
  const lon = (lonDeg * Math.PI) / 180 - Math.PI;
  const cl = Math.cos(lat);
  return [-cl * Math.cos(lon), Math.sin(lat), cl * Math.sin(lon)];
}

export function projectToScreen(
  latDeg: number,
  lonDeg: number,
  phi: number,
  theta: number,
  size: number,
): { x: number; y: number; visible: boolean } {
  const m = markerWorld(latDeg, lonDeg);
  const L = rotationMat(theta, phi);
  // v = L^T inverse rotation — cobe multiplies view rays as rowvec*L, so the
  // forward world→view transform is L * m (column convention)
  const vx = L[0][0] * m[0] + L[1][0] * m[1] + L[2][0] * m[2];
  const vy = L[0][1] * m[0] + L[1][1] * m[1] + L[2][1] * m[2];
  const vz = L[0][2] * m[0] + L[1][2] * m[1] + L[2][2] * m[2];
  // Orthographic projection onto the canvas center; y flipped for DOM.
  const half = size / 2;
  const cx = half;
  const cy = half;
  const x = cx + (vx / 0.8) * half;
  const y = cy - (vy / 0.8) * half;
  // Strict spherical occlusion (spec): beacons must NEVER float outside the sphere.
  //  1. z-test: hide everything rotated onto the back hemisphere (with a small
  //     margin so edge-on dots do not smear across the silhouette).
  //  2. radius-test: the projected point must satisfy hypot(x-cx, y-cy) <= R,
  //     where R is the sphere radius measured in canvas px (0.85 * half � the
  //     sphere fills the canvas with uniform padding at every size).
  const R = half * 0.85;
  const insideDisc = Math.hypot(x - cx, y - cy) <= R;
  const visible = vz > 0.12 && insideDisc;
  return { x, y, visible };
}

export function GlobeLocationPicker({
  selectedLocations,
  workModes,
  onChange,
}: {
  selectedLocations: string[];
  workModes: string[];
  onChange: (patch: { preferredLocations?: string[]; workModes?: string[] }) => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const phiRef = useRef(0.3);
  const thetaRef = useRef(0.35);
  const targetPhiRef = useRef<number | null>(null);
  const pauseRef = useRef(false);
  const sizeRef = useRef(320);
  const pulseRef = useRef(0);
  const [canvasSize, setCanvasSize] = useState(320);
  const [webglError, setWebglError] = useState<string | null>(null);
  const beaconRefs = useRef(new Map<string, HTMLButtonElement>());
  const [, forceRender] = useState(0);

  const selected = new Set(selectedLocations);

  const toggleLocation = (loc: string) => {
    const next = new Set(selectedLocations);
    if (next.has(loc)) next.delete(loc);
    else next.add(loc);
    onChange({ preferredLocations: [...next] });
  };

  const toggleWorkMode = (mode: string) => {
    const next = new Set(workModes);
    if (next.has(mode)) next.delete(mode);
    else next.add(mode);
    onChange({ workModes: [...next] });
  };

  const focusHub = (hub: (typeof HIRING_HUBS)[number]) => {
    // rotate the globe so the hub faces the viewer: phi drives longitude
    targetPhiRef.current = -((hub.lon * Math.PI) / 180 - Math.PI) - Math.PI / 2;
    toggleLocation(hub.city);
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;
    const size = Math.min(360, wrap.clientWidth || 320);
    sizeRef.current = size;
    setCanvasSize(size);

    let globe: { destroy?: () => void } | null = null;
    try {
      globe = createGlobe(canvas, {
        devicePixelRatio: 2,
        width: size * 2,
        height: size * 2,
        phi: phiRef.current,
        theta: thetaRef.current,
        dark: 0,
        diffuse: 3,
        mapSamples: 16000,
        mapBrightness: 2.2,
        mapBaseBrightness: 0.05,
        opacity: 0.85,
        baseColor: [1.02, 1.02, 1.04],
        markerColor: [0, 0.4, 0.8],
        glowColor: [0.95, 0.96, 0.98],
        scale: 1,
        offset: [0, 0],
        markers: HIRING_HUBS.map((h) => ({ location: [h.lat, h.lon] as [number, number], size: 0.028 })),
        onRender: (state) => {
          pulseRef.current += 0.03;
          // gentle auto-rotate unless user is interacting or focus animation running
          if (!pauseRef.current && targetPhiRef.current == null) {
            phiRef.current += 0.0022;
          }
          if (targetPhiRef.current != null) {
            // ease phi toward focus target (shortest arc)
            const target = targetPhiRef.current;
            let delta = target - phiRef.current;
            while (delta > Math.PI) delta -= 2 * Math.PI;
            while (delta < -Math.PI) delta += 2 * Math.PI;
            phiRef.current += delta * 0.06;
            if (Math.abs(delta) < 0.01) targetPhiRef.current = null;
          }
          state.phi = phiRef.current;
          state.theta = thetaRef.current;
          // pulsing beacons: oscillate size subtly (cobe marker sizes are uniform
          // per frame — reassigning markers each frame is the documented pattern)

          // position HTML beacon overlay � exact projection of cobe rotation state
          for (const hub of HIRING_HUBS) {
            const el = beaconRefs.current.get(hub.city);
            if (!el) continue;
            const pos = projectToScreen(hub.lat, hub.lon, phiRef.current, thetaRef.current, sizeRef.current);
            el.style.transform = 'translate(' + (pos.x - 8) + 'px,' + (pos.y - 8) + 'px)';
            el.style.opacity = pos.visible ? '1' : '0';
            el.style.pointerEvents = pos.visible ? 'auto' : 'none';
          }
        },
      } as Parameters<typeof createGlobe>[1]);
    } catch (err) {
      setWebglError(err instanceof Error ? err.message : 'WebGL unavailable');
      return;
    }

    // drag-to-rotate
    let dragging = false;
    let lastX = 0;
    let lastY = 0;
    let moved = 0;
    const down = (e: PointerEvent) => {
      dragging = true;
      moved = 0;
      lastX = e.clientX;
      lastY = e.clientY;
      pauseRef.current = true;
    };
    const move = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      moved += Math.abs(dx) + Math.abs(dy);
      lastX = e.clientX;
      lastY = e.clientY;
      phiRef.current += dx * 0.005;
      thetaRef.current = Math.max(-1.2, Math.min(1.2, thetaRef.current + dy * 0.003));
    };
    const up = () => {
      dragging = false;
      window.setTimeout(() => { pauseRef.current = false; }, 1200);
    };
    canvas.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);

    // beacon click detection — projection against cobe's rotation state
    const click = (e: MouseEvent) => {
      if (moved > 6) return; // was a drag, not a click
      const rect = canvas.getBoundingClientRect();
      const cx = e.clientX - rect.left;
      const cy = e.clientY - rect.top;
      const scale = rect.width / (sizeRef.current || rect.width);
      let best: { hub: (typeof HIRING_HUBS)[number]; dist: number } | null = null;
      for (const hub of HIRING_HUBS) {
        const p = projectToScreen(hub.lat, hub.lon, phiRef.current, thetaRef.current, sizeRef.current);
        if (!p.visible) continue;
        const dx = cx / scale - p.x;
        const dy = cy / scale - p.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < 30 && (!best || dist < best.dist)) best = { hub, dist };
      }
      if (best) focusHub(best.hub);
    };
    canvas.addEventListener('click', click);

    return () => {
      canvas.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      globe?.destroy?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // re-render chips when selection changes (projection positions are computed per click)
  useEffect(() => { forceRender((n) => n + 1); }, [selectedLocations.join('|')]);

  return (
    <div data-testid="globe-location-picker" className="surface-card p-5 space-y-4">
      <div className="flex items-center gap-2.5">
        <span className="w-8 h-8 rounded-lg bg-[#EBF4FF] text-[#0066CC] flex items-center justify-center shrink-0">
          <MapPin size={15} />
        </span>
        <div className="flex-1 min-w-0">
          <div className="text-sm font-semibold text-[#1F2937]">Where would you like to apply?</div>
          <div className="text-[11px] text-[#5B6470]">Click a pulsing hub beacon or chip — multi-select any combination</div>
        </div>
        <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-[#EBF4FF] text-[#0066CC]" data-testid="globe-selection-count">
          {selectedLocations.length} selected
        </span>
      </div>

      <div ref={wrapRef} className="flex justify-center">
        {webglError ? (
          <div className="text-xs text-[#B45309] bg-[#FFFBEB] rounded-md px-4 py-3">Globe unavailable ({webglError}) — use the hub chips below.</div>
        ) : (
          <div className="relative" style={{ width: canvasSize, height: canvasSize }}>
          {HIRING_HUBS.map((hub) => (
            <button
              key={hub.city}
              ref={(el) => {
                if (el) beaconRefs.current.set(hub.city, el);
                else beaconRefs.current.delete(hub.city);
              }}
              data-testid={`beacon-${hub.city.replace(/\s+/g, '-').toLowerCase()}`}
              onClick={() => focusHub(hub)}
              title={hub.city + ', ' + hub.country}
              className="absolute top-0 left-0 w-4 h-4 rounded-full transition-opacity duration-150 z-10"
              style={{ opacity: 0 }}
            >
              <span className={`absolute inset-0 rounded-full ${hub.region === 'india' ? 'bg-[#10B981]' : 'bg-[#0066CC]'} ${selectedLocations.includes(hub.city) ? 'ring-2 ring-offset-1 ' + (hub.region === 'india' ? 'ring-[#10B981]' : 'ring-[#0066CC]') : ''}`} />
              <span className={`absolute inset-0 rounded-full animate-ping ${hub.region === 'india' ? 'bg-[#10B981]/50' : 'bg-[#0066CC]/50'}`} />
            </button>
          ))}
          <canvas
            ref={canvasRef}
            data-testid="globe-canvas"
            width={canvasSize * 2}
            height={canvasSize * 2}
            style={{ width: canvasSize, height: canvasSize, cursor: 'grab', borderRadius: '50%' }}
          />
          {/* crisp single hairline ring � replaces the harsh shaded double border */}
          <div
            data-testid="globe-hairline-ring"
            className="absolute pointer-events-none rounded-full"
            style={{
              width: canvasSize * 0.85,
              height: canvasSize * 0.85,
              top: canvasSize * 0.075,
              left: canvasSize * 0.075,
              border: '1px solid #E2E8F0',
            }}
          />
          </div>
        )}
      </div>

      {/* hub chips — the always-accessible selection path (mirror of beacon clicks) */}
      <div className="flex flex-wrap gap-1.5" data-testid="hub-chips">
        {HIRING_HUBS.map((hub) => {
          const active = selected.has(hub.city);
          return (
            <button
              key={hub.city}
              data-testid={`hub-${hub.city.replace(/\s+/g, '-').toLowerCase()}`}
              onClick={() => focusHub(hub)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-all border ${
                active
                  ? hub.region === 'india'
                    ? 'bg-[#10B981] text-white border-[#10B981] shadow-sm'
                    : 'bg-[#0066CC] text-white border-[#0066CC] shadow-sm'
                  : 'bg-white text-[#5B6470] border-[#E2E6EA] hover:border-[#0066CC]/40 hover:text-[#0066CC]'
              }`}
            >
              <span className={`inline-block w-1.5 h-1.5 rounded-full mr-1.5 ${
                active ? 'bg-white' : hub.region === 'india' ? 'bg-[#10B981]' : 'bg-[#0066CC]'
              }`} />
              {hub.city}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] text-[#5B6470] font-medium mr-1">Remote:</span>
        {REMOTE_OPTIONS.map((opt) => {
          const active = selected.has(opt);
          return (
            <button
              key={opt}
              data-testid={`remote-${opt.includes('India') ? 'india' : 'global'}`}
              onClick={() => toggleLocation(opt)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition-all border ${
                active
                  ? 'bg-[#1E293B] text-white border-[#1E293B]'
                  : 'bg-white text-[#5B6470] border-[#E2E6EA] hover:border-[#1E293B]/40 hover:text-[#1F2937]'
              }`}
            >
              {opt}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#F1F3F5]">
        <span className="text-[11px] text-[#5B6470] font-medium mr-1">Work mode:</span>
        {WORK_MODES.map((mode) => {
          const active = workModes.includes(mode);
          return (
            <button
              key={mode}
              data-testid={`workmode-${mode.toLowerCase()}`}
              onClick={() => toggleWorkMode(mode)}
              className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition-all border ${
                active
                  ? 'bg-[#0066CC] text-white border-[#0066CC]'
                  : 'bg-white text-[#5B6470] border-[#E2E6EA] hover:border-[#0066CC]/40 hover:text-[#0066CC]'
              }`}
            >
              {mode}
            </button>
          );
        })}
        {workModes.length > 0 && (
          <span className="text-[10px] font-mono text-[#10B981] ml-auto" data-testid="workmode-count">{workModes.join(' + ')}</span>
        )}
      </div>
    </div>
  );
}
