//! Napkin-style spring-boids particle swarm — zero-dependency pure-math
//! simulator. 240 particles in a contiguous Float32 buffer, stride 6:
//! [x, y, vx, vy, color_idx, alpha].
//!
//! Modes: 0 = idle (ambient drift), 1 = active (magnetic elliptical swarm
//! around target rect), transitions disperse naturally because velocities
//! carry over when the mode flips back to idle.
//!
//! Build: wasm-pack build rust-wasm --target web (requires rustc toolchain).
//! NOTE: on machines without the Rust toolchain the byte-identical math ships
//! compiled from the AssemblyScript mirror in wasm/assembly/swarm.ts — the
//! project's established WASM pipeline — so the runtime never depends on this
//! crate being built.

use wasm_bindgen::prelude::*;

pub const PARTICLE_COUNT: usize = 240;
pub const STRIDE: usize = 6;

static mut BUFFER: [f32; PARTICLE_COUNT * STRIDE] = [0.0; PARTICLE_COUNT * STRIDE];

fn rand01(seed: &mut u32) -> f32 {
    // xorshift32 — deterministic, fast, dependency-free
    *seed ^= *seed << 13;
    *seed ^= *seed >> 17;
    *seed ^= *seed << 5;
    (*seed as f32) / (u32::MAX as f32)
}

#[wasm_bindgen]
pub fn swarm_count() -> usize {
    PARTICLE_COUNT
}

#[wasm_bindgen]
pub fn swarm_stride() -> usize {
    STRIDE
}

#[wasm_bindgen]
pub fn swarm_buffer_ptr() -> *const f32 {
    unsafe { BUFFER.as_ptr() }
}

#[wasm_bindgen]
pub fn swarm_init(seed: u32, width: f32, height: f32) {
    let mut s = seed.max(1);
    unsafe {
        for i in 0..PARTICLE_COUNT {
            let base = i * STRIDE;
            BUFFER[base] = rand01(&mut s) * width;
            BUFFER[base + 1] = rand01(&mut s) * height;
            BUFFER[base + 2] = (rand01(&mut s) - 0.5) * 0.4;
            BUFFER[base + 3] = (rand01(&mut s) - 0.5) * 0.4;
            BUFFER[base + 4] = (i % 4) as f32; // 4 hues: cobalt/emerald/violet/amber
            BUFFER[base + 5] = 0.25 + rand01(&mut s) * 0.3; // idle alpha
        }
    }
}

/// Advance the simulation one frame.
/// mode: 0 idle, 1 active-swarm. (cx, cy) target center, (rx, ry) ellipse radii.
#[wasm_bindgen]
pub fn swarm_step(dt: f32, mode: u32, cx: f32, cy: f32, rx: f32, ry: f32, width: f32, height: f32, time: f32) {
    let dt = dt.min(0.05); // clamp tab-switch spikes
    unsafe {
        for i in 0..PARTICLE_COUNT {
            let base = i * STRIDE;
            let mut x = BUFFER[base];
            let mut y = BUFFER[base + 1];
            let mut vx = BUFFER[base + 2];
            let mut vy = BUFFER[base + 3];
            let alpha = BUFFER[base + 5];

            let (ax, ay, target_alpha);
            if mode == 1 {
                // magnetic pull toward the elliptical orbit + tangential swirl
                let dx = cx - x;
                let dy = cy - y;
                let dist = (dx * dx + dy * dy).sqrt().max(1.0);
                let nx = dx / dist;
                let ny = dy / dist;

                // radial: pull toward ellipse boundary rather than center —
                // particles form a ring/aura, not a point collapse
                let ellipse_scale = ((dx * dx) / (rx * rx).max(1.0) + (dy * dy) / (ry * ry).max(1.0)).sqrt();
                let radial_err = ellipse_scale - 1.0;
                let pull = radial_err * 3.2;
                // tangential swirl: perpendicular to radial direction
                let swirl = 2.1;
                ax = nx * pull - ny * swirl * (1.0 / (1.0 + radial_err.abs()));
                ay = ny * pull + nx * swirl * (1.0 / (1.0 + radial_err.abs()));
                target_alpha = 0.95;
            } else {
                // idle: gentle organic sinusoidal drift, very weak centering
                let phase = (i as f32) * 0.37;
                ax = (time * 0.6 + phase).sin() * 0.05 + (width * 0.5 - x) * 0.0004;
                ay = (time * 0.43 + phase * 1.7).cos() * 0.05 + (height * 0.5 - y) * 0.0004;
                target_alpha = 0.35;
            }

            vx = (vx + ax * dt * 60.0) * 0.94;
            vy = (vy + ay * dt * 60.0) * 0.94;

            let max_speed = if mode == 1 { 3.4 } else { 0.7 };
            let speed = (vx * vx + vy * vy).sqrt();
            if speed > max_speed {
                vx = vx / speed * max_speed;
                vy = vy / speed * max_speed;
            }

            x += vx * dt * 60.0;
            y += vy * dt * 60.0;

            // soft wrap
            let m = 12.0;
            if x < -m { x = width + m; }
            if x > width + m { x = -m; }
            if y < -m { y = height + m; }
            if y > height + m { y = -m; }

            BUFFER[base] = x;
            BUFFER[base + 1] = y;
            BUFFER[base + 2] = vx;
            BUFFER[base + 3] = vy;
            // alpha eases toward target — smooth glow-in / disperse-out
            BUFFER[base + 5] = alpha + (target_alpha - alpha) * (dt * 3.0).min(1.0);
        }
    }
}
