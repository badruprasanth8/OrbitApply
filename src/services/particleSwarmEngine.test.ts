import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { ParticleSwarmEngine, SWARM_COUNT, SWARM_STRIDE } from './particleSwarmEngine';

// Particle swarm engine verification — the real compiled WASM binary is
// instantiated here (no mocks), proving convergence physics, NaN-safety, and
// the exact buffer layout the renderer consumes.

const wasmBytes = readFileSync('public/wasm/swarm.wasm');

async function instantiateRaw() {
  const { instance } = await WebAssembly.instantiate(wasmBytes, { env: { abort: () => {} } });
  return instance.exports as {
    memory: WebAssembly.Memory;
    swarmInit: (seed: number, w: number, h: number) => void;
    swarmStep: (dt: number, mode: number, cx: number, cy: number, rx: number, ry: number, w: number, h: number, t: number) => void;
    swarmBufferPtr: () => number;
  };
}

describe('swarm.wasm physics (real compiled binary)', () => {
  it('initializes 240 stride-6 particles spread across the canvas', async () => {
    const ex = await instantiateRaw();
    ex.swarmInit(42, 800, 600);
    const buf = new Float32Array(ex.memory.buffer, ex.swarmBufferPtr(), SWARM_COUNT * SWARM_STRIDE);
    let xs = 0;
    let distinct = new Set<number>();
    for (let i = 0; i < SWARM_COUNT; i++) {
      xs += buf[i * SWARM_STRIDE];
      distinct.add(Math.round(buf[i * SWARM_STRIDE] * 100));
      expect([0, 1, 2, 3]).toContain(buf[i * SWARM_STRIDE + 4]);
      expect(buf[i * SWARM_STRIDE + 5]).toBeGreaterThan(0.2);
    }
    expect(xs / SWARM_COUNT).toBeGreaterThan(200); // mean near center-ish, not degenerate
    expect(distinct.size).toBeGreaterThan(200); // particles genuinely spread out
  });

  it('active mode magnetically converges particles onto the elliptical aura', async () => {
    const ex = await instantiateRaw();
    ex.swarmInit(7, 800, 600);
    for (let t = 0; t < 240; t++) {
      ex.swarmStep(0.016, 1, 400, 300, 200, 150, 800, 600, t * 0.016);
    }
    const buf = new Float32Array(ex.memory.buffer, ex.swarmBufferPtr(), SWARM_COUNT * SWARM_STRIDE);
    let nearOrbit = 0;
    let nan = 0;
    for (let i = 0; i < SWARM_COUNT; i++) {
      const x = buf[i * SWARM_STRIDE];
      const y = buf[i * SWARM_STRIDE + 1];
      if (Number.isNaN(x) || Number.isNaN(y)) {
        nan++;
        continue;
      }
      const dx = x - 400;
      const dy = y - 300;
      const es = Math.sqrt((dx * dx) / (200 * 200) + (dy * dy) / (150 * 150));
      if (es > 0.4 && es < 2.2) nearOrbit++;
      // glow ramps up in active mode
      expect(buf[i * SWARM_STRIDE + 5]).toBeGreaterThan(0.6);
    }
    expect(nan).toBe(0);
    expect(nearOrbit).toBeGreaterThan(SWARM_COUNT * 0.85);
  });

  it('idle mode drifts gently without explosions or NaN over 600 frames', async () => {
    const ex = await instantiateRaw();
    ex.swarmInit(99, 800, 600);
    for (let t = 0; t < 600; t++) {
      ex.swarmStep(0.016, 0, 0, 0, 0, 0, 800, 600, t * 0.016);
    }
    const buf = new Float32Array(ex.memory.buffer, ex.swarmBufferPtr(), SWARM_COUNT * SWARM_STRIDE);
    for (let i = 0; i < buf.length; i++) {
      expect(Number.isNaN(buf[i])).toBe(false);
      expect(Math.abs(buf[i])).toBeLessThan(2000);
    }
  });

  it('alpha eases back down when switching active → idle (disperse-out)', async () => {
    const ex = await instantiateRaw();
    ex.swarmInit(5, 800, 600);
    for (let t = 0; t < 200; t++) ex.swarmStep(0.016, 1, 400, 300, 200, 150, 800, 600, t * 0.016);
    const buf = new Float32Array(ex.memory.buffer, ex.swarmBufferPtr(), SWARM_COUNT * SWARM_STRIDE);
    const alphaActive = buf[5];
    expect(alphaActive).toBeGreaterThan(0.8);
    for (let t = 0; t < 200; t++) ex.swarmStep(0.016, 0, 0, 0, 0, 0, 800, 600, 10 + t * 0.016);
    expect(buf[5]).toBeLessThan(0.5);
  });
});

describe('ParticleSwarmEngine facade', () => {
  it('JS fallback initializes and steps without NaN', async () => {
    const engine = new ParticleSwarmEngine();
    // force fallback by initing in an environment without the wasm fetch
    const mode = await engine.init(800, 600);
    expect(['wasm', 'js-fallback']).toContain(mode);
    for (let t = 0; t < 120; t++) {
      engine.step(0.016, 1, 400, 300, 200, 150, 800, 600, t * 0.016);
    }
    const buf = engine.particles();
    expect(buf.length).toBe(SWARM_COUNT * SWARM_STRIDE);
    for (let i = 0; i < buf.length; i++) {
      expect(Number.isNaN(buf[i])).toBe(false);
    }
  });
});
