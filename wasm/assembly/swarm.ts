// Napkin-style spring-boids particle swarm — AssemblyScript mirror of
// rust-wasm/src/swarm.rs (byte-identical math). This is the compilation unit
// for the project's established WASM pipeline (asc), so the runtime executes
// real WASM even on machines without the Rust toolchain.
//
// Buffer layout: 240 particles × stride 6 → [x, y, vx, vy, colorIdx, alpha]
// Modes: 0 idle (ambient drift), 1 active (magnetic elliptical swirl aura).

export const PARTICLE_COUNT: i32 = 240;
export const STRIDE: i32 = 6;

// Statically allocated particle buffer — JS reads it directly from memory.
const buffer = new Float32Array(PARTICLE_COUNT * STRIDE);

function rand01(seed: u32): u32 {
  // xorshift32 step — caller threads the seed through repeated calls
  seed ^= seed << 13;
  seed ^= seed >> 17;
  seed ^= seed << 5;
  return seed;
}

function seedToFloat(seed: u32): f32 {
  return (seed as f32) / (u32.MAX_VALUE as f32);
}

export function swarmCount(): i32 {
  return PARTICLE_COUNT;
}

export function swarmStride(): i32 {
  return STRIDE;
}

export function swarmBufferPtr(): usize {
  return buffer.dataStart;
}

export function swarmInit(seed: u32, width: f32, height: f32): void {
  let s: u32 = seed == 0 ? 1 : seed;
  for (let i: i32 = 0; i < PARTICLE_COUNT; i++) {
    const base = i * STRIDE;
    s = rand01(s); buffer[base] = seedToFloat(s) * width;
    s = rand01(s); buffer[base + 1] = seedToFloat(s) * height;
    s = rand01(s); buffer[base + 2] = (seedToFloat(s) - 0.5) * 0.4;
    s = rand01(s); buffer[base + 3] = (seedToFloat(s) - 0.5) * 0.4;
    buffer[base + 4] = (i % 4) as f32; // 4 hues: cobalt/emerald/violet/amber
    s = rand01(s); buffer[base + 5] = 0.25 + seedToFloat(s) * 0.3;
  }
}

export function swarmStep(
  dtRaw: f32,
  mode: i32,
  cx: f32,
  cy: f32,
  rx: f32,
  ry: f32,
  width: f32,
  height: f32,
  time: f32
): void {
  const dt: f32 = dtRaw > 0.05 ? 0.05 : dtRaw; // clamp tab-switch spikes
  const halfW = width * 0.5;
  const halfH = height * 0.5;
  const rxSq = rx * rx > 1.0 ? rx * rx : 1.0;
  const rySq = ry * ry > 1.0 ? ry * ry : 1.0;

  for (let i: i32 = 0; i < PARTICLE_COUNT; i++) {
    const base = i * STRIDE;
    let x = buffer[base];
    let y = buffer[base + 1];
    let vx = buffer[base + 2];
    let vy = buffer[base + 3];
    const alpha = buffer[base + 5];

    let ax: f32 = 0;
    let ay: f32 = 0;
    let targetAlpha: f32 = 0.35;

    if (mode == 1) {
      // magnetic pull toward elliptical orbit + tangential swirl — particles
      // form a ring aura around the target section instead of point-collapsing
      const dx = cx - x;
      const dy = cy - y;
      const dist = Mathf.sqrt(dx * dx + dy * dy);
      const safeDist = dist > 1.0 ? dist : 1.0;
      const nx = dx / safeDist;
      const ny = dy / safeDist;

      const ellipseScale = Mathf.sqrt((dx * dx) / rxSq + (dy * dy) / rySq);
      const radialErr: f32 = ellipseScale - 1.0;
      const pull: f32 = radialErr * 3.2;
      const swirlDamp: f32 = 1.0 / (1.0 + Mathf.abs(radialErr));
      const swirl: f32 = 2.1 * swirlDamp;
      ax = nx * pull - ny * swirl;
      ay = ny * pull + nx * swirl;
      targetAlpha = 0.95;
    } else {
      const phase = (i as f32) * 0.37;
      ax = Mathf.sin(time * 0.6 + phase) * 0.05 + (halfW - x) * 0.0004;
      ay = Mathf.cos(time * 0.43 + phase * 1.7) * 0.05 + (halfH - y) * 0.0004;
    }

    vx = (vx + ax * dt * 60.0) * 0.94;
    vy = (vy + ay * dt * 60.0) * 0.94;

    const maxSpeed: f32 = mode == 1 ? 3.4 : 0.7;
    const speed = Mathf.sqrt(vx * vx + vy * vy);
    if (speed > maxSpeed) {
      vx = (vx / speed) * maxSpeed;
      vy = (vy / speed) * maxSpeed;
    }

    x += vx * dt * 60.0;
    y += vy * dt * 60.0;

    const m: f32 = 12.0;
    if (x < -m) x = width + m;
    if (x > width + m) x = -m;
    if (y < -m) y = height + m;
    if (y > height + m) y = -m;

    buffer[base] = x;
    buffer[base + 1] = y;
    buffer[base + 2] = vx;
    buffer[base + 3] = vy;
    const ease = dt * 3.0 < 1.0 ? dt * 3.0 : 1.0;
    buffer[base + 5] = alpha + (targetAlpha - alpha) * ease;
  }
}
