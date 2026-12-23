import { useEffect, useRef } from 'react';

/**
 * Napkin AI-inspired flocking dots — Craig Reynolds' Boids on a lightweight
 * 60fps canvas. 45 tiny dots (cobalt + slate). In idle they wander gently and
 * organically; in thinking mode they flock together into a cohesive swirling
 * cluster, then disperse when the work completes.
 */

interface Boid {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
}

const COUNT = 45;
const COLORS = ['#0052CC', '#64748B'];

export function FlockingDotsCanvas({ thinking, className }: { thinking: boolean; className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const thinkingRef = useRef(thinking);
  thinkingRef.current = thinking;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let raf = 0;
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

    const boids: Boid[] = Array.from({ length: COUNT }, (_, i) => ({
      x: Math.random() * 300,
      y: Math.random() * 80,
      vx: (Math.random() - 0.5) * 0.6,
      vy: (Math.random() - 0.5) * 0.6,
      color: COLORS[i % 3 === 0 ? 0 : 1],
    }));

    const PERCEPTION = 42;
    const SEPARATION_DIST = 14;
    let time = 0;

    const step = () => {
      time += 1;
      const isThinking = thinkingRef.current;
      const cx = width / 2;
      const cy = height / 2;

      ctx.clearRect(0, 0, width, height);

      for (const b of boids) {
        let sepX = 0; let sepY = 0;
        let aliX = 0; let aliY = 0;
        let cohX = 0; let cohY = 0;
        let neighbors = 0;

        for (const o of boids) {
          if (o === b) continue;
          const dx = o.x - b.x;
          const dy = o.y - b.y;
          const d = Math.hypot(dx, dy);
          if (d < PERCEPTION && d > 0) {
            aliX += o.vx; aliY += o.vy;
            cohX += o.x; cohY += o.y;
            neighbors += 1;
            if (d < SEPARATION_DIST) {
              sepX -= dx / d;
              sepY -= dy / d;
            }
          }
        }

        let ax = 0; let ay = 0;

        if (neighbors > 0) {
          // alignment
          ax += ((aliX / neighbors) - b.vx) * 0.04;
          ay += ((aliY / neighbors) - b.vy) * 0.04;
          // cohesion — stronger when thinking so dots gather into a cluster
          const cohStrength = isThinking ? 0.006 : 0.0015;
          ax += ((cohX / neighbors) - b.x) * cohStrength;
          ay += ((cohY / neighbors) - b.y) * cohStrength;
        }
        // separation — always on, stronger in thinking so the cluster stays airy
        const sepStrength = isThinking ? 0.09 : 0.05;
        ax += sepX * sepStrength;
        ay += sepY * sepStrength;

        if (isThinking) {
          // swirl: gentle pull toward center + tangential rotation for the
          // cohesive swirling-cluster look
          const dx = cx - b.x;
          const dy = cy - b.y;
          const d = Math.hypot(dx, dy) || 1;
          ax += (dx / d) * 0.05 + (-dy / d) * 0.06;
          ay += (dy / d) * 0.05 + (dx / d) * 0.06;
        } else {
          // idle wander — organic sinusoidal drift
          ax += Math.sin(time * 0.01 + b.x * 0.05) * 0.012;
          ay += Math.cos(time * 0.013 + b.y * 0.07) * 0.012;
        }

        b.vx += ax;
        b.vy += ay;

        const maxSpeed = isThinking ? 2.2 : 0.9;
        const speed = Math.hypot(b.vx, b.vy);
        if (speed > maxSpeed) {
          b.vx = (b.vx / speed) * maxSpeed;
          b.vy = (b.vy / speed) * maxSpeed;
        }

        b.x += b.vx;
        b.y += b.vy;

        // soft edge wrap
        const margin = 8;
        if (b.x < -margin) b.x = width + margin;
        if (b.x > width + margin) b.x = -margin;
        if (b.y < -margin) b.y = height + margin;
        if (b.y > height + margin) b.y = -margin;

        ctx.beginPath();
        ctx.arc(b.x, b.y, 1.25, 0, Math.PI * 2);
        ctx.fillStyle = b.color;
        ctx.globalAlpha = isThinking ? 0.95 : 0.6;
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

  return <canvas ref={canvasRef} className={className} style={{ width: '100%', height: '100%', display: 'block' }} />;
}
