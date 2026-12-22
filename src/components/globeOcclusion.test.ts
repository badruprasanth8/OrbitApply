import { describe, it, expect } from 'vitest';
import { projectToScreen } from './GlobeLocationPicker';

/**
 * Spherical occlusion contract (spec section 0.1):
 *  - back-hemisphere points (z < 0 after rotation) must never be visible
 *  - every visible point must satisfy hypot(x - cx, y - cy) <= R
 *  - the floating-dot regression from the live audit must never recur
 */
describe('globe beacon spherical occlusion', () => {
  const SIZE = 320;
  const half = SIZE / 2;
  const R = half * 0.85;

  it('hides points rotated onto the back hemisphere', () => {
    // phi rotates the globe ~180deg so the original front point moves behind
    const front = projectToScreen(12.97, 77.59, 0.3, 0.35, SIZE); // Bengaluru front
    const back = projectToScreen(12.97, 77.59, 0.3 + Math.PI, 0.35, SIZE);
    // exactly one of front/back may be visible — never both
    expect(front.visible !== back.visible).toBe(true);
  });

  it('every visible point across a full rotation sweep satisfies hypot <= R', () => {
    const hubs: Array<[number, number]> = [
      [12.97, 77.59], // Bengaluru
      [19.07, 72.87], // Mumbai
      [37.77, -122.41], // SF
      [40.71, -74.0], // NY
      [51.5, -0.12], // London
      [1.35, 103.8], // Singapore
      [25.2, 55.27], // Dubai
    ];
    let visibleCount = 0;
    for (let phi = 0; phi < Math.PI * 2; phi += 0.15) {
      for (const [lat, lon] of hubs) {
        const p = projectToScreen(lat, lon, phi, 0.35, SIZE);
        if (!p.visible) continue;
        visibleCount++;
        const d = Math.hypot(p.x - half, p.y - half);
        expect(d).toBeLessThanOrEqual(R + 0.001);
      }
    }
    // sanity: the sweep actually exercised visible points
    expect(visibleCount).toBeGreaterThan(50);
  });

  it('z-threshold occlusion — visible points always have positive depth margin', () => {
    // a point at the exact silhouette edge (z ~ 0) must NOT be visible,
    // preventing edge-smearing floaters
    const probes: Array<[number, number]> = [[0, 0], [12.97, 77.59], [51.5, -0.12]];
    for (const [lat, lon] of probes) {
      for (let phi = 0; phi < Math.PI * 2; phi += 0.05) {
        const p = projectToScreen(lat, lon, phi, 0.35, SIZE);
        if (p.visible) {
          // visible beacons sit strictly inside the disc with margin, never on the rim
          const d = Math.hypot(p.x - half, p.y - half);
          expect(d).toBeLessThan(R);
        }
      }
    }
  });

  it('the live-audit regression: no beacon renders in empty space upper-right of sphere', () => {
    // the audit screenshot showed a dot floating upper-right outside the sphere —
    // that configuration was a back-hemisphere beacon with positive-z leakage.
    // assert: any point whose screen position is outside the disc is not visible.
    for (let phi = 0; phi < Math.PI * 2; phi += 0.1) {
      for (let theta = -0.8; theta <= 0.8; theta += 0.2) {
        const p = projectToScreen(37.77, -122.41, phi, theta, SIZE);
        const d = Math.hypot(p.x - half, p.y - half);
        if (d > R) expect(p.visible).toBe(false);
      }
    }
  });
});
