import { useEffect, useRef } from 'react';
import { ParticleSwarmEngine, SWARM_COUNT, SWARM_STRIDE, type SwarmMode } from '../services/particleSwarmEngine';

/**
 * SwarmCanvas — 60fps renderer for the WASM particle swarm. Multi-hue
 * additive glow (cobalt / emerald / violet / amber); particles are 1.5px
 * cores wrapped in soft radial light. Physics runs in WASM when available,
 * byte-identical JS otherwise — the visuals are indistinguishable either way.
 */

const HUES: Array<[number, number, number]> = [
  [0, 82, 204], // cobalt #0052CC
  [16, 185, 129], // emerald #10B981
  [124, 58, 237], // violet #7C3AED
  [245, 158, 11], // amber #F59E0B
];

export interface SwarmTarget {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
}

export function SwarmCanvas({
  active,
  target,
  className,
  onEngineMode,
}: {
  active: boolean;
  /** target rect center/radii in CSS px relative to the canvas — null means full-sheet aura */
  target: SwarmTarget | null;
  className?: string;
  onEngineMode?: (mode: 'wasm' | 'js-fallback') => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const activeRef = useRef(active);
  const targetRef = useRef(target);
  activeRef.current = active;
  targetRef.current = target;
  const onEngineModeRef = useRef(onEngineMode);
  onEngineModeRef.current = onEngineMode;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let raf = 0;
    let cancelled = false;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      canvas.width = Math.max(1, width * dpr);
      canvas.height = Math.max(1, height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const engine = new ParticleSwarmEngine();
    let ready = false;
    void engine.init(800, 600).then((mode) => {
      if (!cancelled) {
        ready = true;
        onEngineModeRef.current?.(mode);
      }
    });

    let last = performance.now();
    const start = last;

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (!ready) return;
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      const time = (now - start) / 1000;

      const mode: SwarmMode = activeRef.current ? 1 : 0;
      const t = targetRef.current;
      const cx = t?.cx ?? width / 2;
      const cy = t?.cy ?? height / 2;
      const rx = t?.rx ?? width * 0.32;
      const ry = t?.ry ?? height * 0.3;

      engine.step(dt, mode, cx, cy, rx, ry, width, height, time);

      ctx.clearRect(0, 0, width, height);
      ctx.globalCompositeOperation = 'lighter';

      const buf = engine.particles();
      for (let i = 0; i < SWARM_COUNT; i++) {
        const base = i * SWARM_STRIDE;
        const x = buf[base];
        const y = buf[base + 1];
        const hue = HUES[buf[base + 4] | 0] ?? HUES[0];
        const alpha = buf[base + 5];

        // glow halo
        const r = 7;
        const grad = ctx.createRadialGradient(x, y, 0, x, y, r);
        grad.addColorStop(0, `rgba(${hue[0]},${hue[1]},${hue[2]},${(alpha * 0.5).toFixed(3)})`);
        grad.addColorStop(1, `rgba(${hue[0]},${hue[1]},${hue[2]},0)`);
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();

        // bright core
        ctx.beginPath();
        ctx.arc(x, y, 1.5, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${hue[0]},${hue[1]},${hue[2]},${Math.min(alpha + 0.15, 1).toFixed(3)})`;
        ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

  return <canvas ref={canvasRef} className={className} style={{ width: '100%', height: '100%', display: 'block' }} />;
}
