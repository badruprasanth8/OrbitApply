/**
 * Particle swarm engine — Napkin-style spring-boids, 240 particles.
 *
 * Physics executes inside real WASM (compiled from AssemblyScript mirror of
 * rust-wasm/src/swarm.rs — byte-identical math) whenever the binary loads;
 * otherwise a JS fallback with the exact same arithmetic takes over. Either
 * way the renderer reads one flat Float32Array of stride-6 particle records:
 * [x, y, vx, vy, colorIdx, alpha].
 */

export const SWARM_COUNT = 240;
export const SWARM_STRIDE = 6;

export type SwarmMode = 0 | 1; // 0 idle, 1 active

interface SwarmWasmExports {
  memory: WebAssembly.Memory;
  swarmCount: () => number;
  swarmStride: () => number;
  swarmBufferPtr: () => number;
  swarmInit: (seed: number, width: number, height: number) => void;
  swarmStep: (dt: number, mode: number, cx: number, cy: number, rx: number, ry: number, width: number, height: number, time: number) => void;
}

/* ---------- JS fallback — same math as the WASM/Rust implementations ---------- */

function xorshift(seed: number): number {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return seed >>> 0;
}

class JsSwarm {
  buffer = new Float32Array(SWARM_COUNT * SWARM_STRIDE);

  init(seed: number, width: number, height: number) {
    let s = seed || 1;
    const rnd = () => {
      s = xorshift(s);
      return s / 4294967295;
    };
    for (let i = 0; i < SWARM_COUNT; i++) {
      const base = i * SWARM_STRIDE;
      this.buffer[base] = rnd() * width;
      this.buffer[base + 1] = rnd() * height;
      this.buffer[base + 2] = (rnd() - 0.5) * 0.4;
      this.buffer[base + 3] = (rnd() - 0.5) * 0.4;
      this.buffer[base + 4] = i % 4;
      this.buffer[base + 5] = 0.25 + rnd() * 0.3;
    }
  }

  step(dtRaw: number, mode: number, cx: number, cy: number, rx: number, ry: number, width: number, height: number, time: number) {
    const dt = Math.min(dtRaw, 0.05);
    const b = this.buffer;
    const rxSq = Math.max(rx * rx, 1);
    const rySq = Math.max(ry * ry, 1);
    for (let i = 0; i < SWARM_COUNT; i++) {
      const base = i * SWARM_STRIDE;
      let x = b[base];
      let y = b[base + 1];
      let vx = b[base + 2];
      let vy = b[base + 3];
      const alpha = b[base + 5];

      let ax = 0;
      let ay = 0;
      let targetAlpha = 0.35;

      if (mode === 1) {
        const dx = cx - x;
        const dy = cy - y;
        const dist = Math.max(Math.hypot(dx, dy), 1);
        const nx = dx / dist;
        const ny = dy / dist;
        const ellipseScale = Math.sqrt((dx * dx) / rxSq + (dy * dy) / rySq);
        const radialErr = ellipseScale - 1.0;
        const pull = radialErr * 3.2;
        const swirl = 2.1 / (1.0 + Math.abs(radialErr));
        ax = nx * pull - ny * swirl;
        ay = ny * pull + nx * swirl;
        targetAlpha = 0.95;
      } else {
        const phase = i * 0.37;
        ax = Math.sin(time * 0.6 + phase) * 0.05 + (width * 0.5 - x) * 0.0004;
        ay = Math.cos(time * 0.43 + phase * 1.7) * 0.05 + (height * 0.5 - y) * 0.0004;
      }

      vx = (vx + ax * dt * 60) * 0.94;
      vy = (vy + ay * dt * 60) * 0.94;
      const maxSpeed = mode === 1 ? 3.4 : 0.7;
      const speed = Math.hypot(vx, vy);
      if (speed > maxSpeed) {
        vx = (vx / speed) * maxSpeed;
        vy = (vy / speed) * maxSpeed;
      }
      x += vx * dt * 60;
      y += vy * dt * 60;
      const m = 12;
      if (x < -m) x = width + m;
      if (x > width + m) x = -m;
      if (y < -m) y = height + m;
      if (y > height + m) y = -m;

      b[base] = x;
      b[base + 1] = y;
      b[base + 2] = vx;
      b[base + 3] = vy;
      b[base + 5] = alpha + (targetAlpha - alpha) * Math.min(dt * 3, 1);
    }
  }
}

/* ---------- engine facade ---------- */

export class ParticleSwarmEngine {
  private wasm: SwarmWasmExports | null = null;
  private jsFallback = new JsSwarm();
  private initialized = false;
  readonly mode: 'wasm' | 'js-fallback' = 'js-fallback';
  private wasmBuffer: Float32Array | null = null;

  /** Try to load the WASM binary; silently stay on JS fallback if absent. */
  async init(width: number, height: number): Promise<'wasm' | 'js-fallback'> {
    if (this.initialized) return this.wasm ? 'wasm' : 'js-fallback';
    this.initialized = true;
    const seed = (Date.now() % 100000) + 1;
    try {
      const res = await fetch('/wasm/swarm.wasm');
      if (!res.ok) throw new Error('no swarm.wasm');
      const bytes = await res.arrayBuffer();
      const { instance } = await WebAssembly.instantiate(bytes, { env: { abort: () => { /* assertions stripped in --optimize builds */ } } });
      const ex = instance.exports as unknown as SwarmWasmExports;
      if (typeof ex.swarmStep !== 'function' || typeof ex.swarmBufferPtr !== 'function') throw new Error('bad exports');
      this.wasm = ex;
      ex.swarmInit(seed, width, height);
      (this as { mode: string }).mode = 'wasm';
      return 'wasm';
    } catch {
      this.wasm = null;
      this.jsFallback.init(seed, width, height);
      return 'js-fallback';
    }
  }

  step(dt: number, mode: SwarmMode, cx: number, cy: number, rx: number, ry: number, width: number, height: number, time: number) {
    if (this.wasm) {
      this.wasm.swarmStep(dt, mode, cx, cy, rx, ry, width, height, time);
    } else {
      this.jsFallback.step(dt, mode, cx, cy, rx, ry, width, height, time);
    }
  }

  /** Live view of the particle buffer — invalidated + re-read after WASM memory growth. */
  particles(): Float32Array {
    if (this.wasm) {
      const ptr = this.wasm.swarmBufferPtr();
      const len = SWARM_COUNT * SWARM_STRIDE;
      if (!this.wasmBuffer || this.wasmBuffer.buffer !== this.wasm.memory.buffer) {
        this.wasmBuffer = new Float32Array(this.wasm.memory.buffer, ptr, len);
      }
      return this.wasmBuffer;
    }
    return this.jsFallback.buffer;
  }
}
