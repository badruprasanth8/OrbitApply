import type { ReactNode } from 'react';
/**
 * Illustrated empty states — flat geometric scenes in the product's slate/cobalt
 * language with one warm accent. Inspired by the resume-now study: every empty
 * surface should be a small scene, not a bare text line. Pure inline SVG,
 * zero assets, renders identically everywhere.
 */

function Scene({ children, accent = '#F59E0B' }: { children: ReactNode; accent?: string }) {
  return (
    <svg viewBox="0 0 160 110" className="mx-auto" style={{ width: 120, height: 'auto' }} aria-hidden="true">
      {/* organic background blob — the warmth device */}
      <ellipse cx="80" cy="58" rx="62" ry="46" fill={accent} opacity="0.12" />
      <ellipse cx="105" cy="40" rx="28" ry="20" fill={accent} opacity="0.08" />
      {children}
    </svg>
  );
}

/** Magnifier hovering over a document — scanning/discovery surfaces. */
export function ScanScene() {
  return (
    <Scene accent="#0052CC">
      <rect x="48" y="22" width="48" height="62" rx="5" fill="#fff" stroke="#CBD5E1" strokeWidth="2" />
      <rect x="56" y="32" width="24" height="4" rx="2" fill="#0052CC" />
      <rect x="56" y="42" width="32" height="3" rx="1.5" fill="#E2E8F0" />
      <rect x="56" y="49" width="28" height="3" rx="1.5" fill="#E2E8F0" />
      <rect x="56" y="56" width="32" height="3" rx="1.5" fill="#E2E8F0" />
      <rect x="56" y="63" width="20" height="3" rx="1.5" fill="#E2E8F0" />
      <circle cx="98" cy="66" r="15" fill="#fff" stroke="#0052CC" strokeWidth="3" opacity="0.92" />
      <line x1="109" y1="77" x2="120" y2="88" stroke="#0052CC" strokeWidth="4" strokeLinecap="round" />
      <circle cx="98" cy="66" r="6" fill="#0052CC" opacity="0.2" />
    </Scene>
  );
}

/** Ascending pipeline cards — tracking surfaces. */
export function TrackScene() {
  return (
    <Scene accent="#10B981">
      <rect x="30" y="62" width="26" height="26" rx="4" fill="#fff" stroke="#CBD5E1" strokeWidth="2" />
      <rect x="66" y="46" width="26" height="42" rx="4" fill="#fff" stroke="#CBD5E1" strokeWidth="2" />
      <rect x="102" y="28" width="26" height="60" rx="4" fill="#fff" stroke="#10B981" strokeWidth="2" />
      <rect x="36" y="70" width="14" height="3.5" rx="1.75" fill="#E2E8F0" />
      <rect x="72" y="56" width="14" height="3.5" rx="1.75" fill="#E2E8F0" />
      <rect x="72" y="64" width="10" height="3.5" rx="1.75" fill="#E2E8F0" />
      <rect x="108" y="40" width="14" height="3.5" rx="1.75" fill="#10B981" opacity="0.5" />
      <rect x="108" y="48" width="10" height="3.5" rx="1.75" fill="#E2E8F0" />
      <path d="M 36 52 L 72 36 L 104 20" stroke="#10B981" strokeWidth="2.5" strokeDasharray="4 4" fill="none" strokeLinecap="round" />
      <circle cx="108" cy="19" r="4" fill="#10B981" />
    </Scene>
  );
}

/** Rising bars with a star — analytics/achievement surfaces. */
export function ChartScene() {
  return (
    <Scene accent="#F59E0B">
      <rect x="42" y="62" width="14" height="26" rx="3" fill="#CBD5E1" />
      <rect x="62" y="50" width="14" height="38" rx="3" fill="#94A3B8" />
      <rect x="82" y="38" width="14" height="50" rx="3" fill="#0052CC" />
      <rect x="102" y="26" width="14" height="62" rx="3" fill="#0747A6" />
      <path d="M 40 56 L 68 42 L 90 30 L 112 16" stroke="#F59E0B" strokeWidth="2.5" fill="none" strokeLinecap="round" />
      <path d="M 112 8 l 2.2 4.8 5.2 .6 -3.8 3.5 1 5.1 -4.6 -2.6 -4.6 2.6 1 -5.1 -3.8 -3.5 5.2 -.6 z" fill="#F59E0B" />
    </Scene>
  );
}

/** Document with an upward arrow — upload/import surfaces. */
export function UploadScene() {
  return (
    <Scene accent="#0052CC">
      <rect x="56" y="24" width="48" height="60" rx="5" fill="#fff" stroke="#CBD5E1" strokeWidth="2" />
      <rect x="64" y="34" width="22" height="4" rx="2" fill="#0052CC" />
      <rect x="64" y="44" width="32" height="3" rx="1.5" fill="#E2E8F0" />
      <rect x="64" y="51" width="28" height="3" rx="1.5" fill="#E2E8F0" />
      <rect x="64" y="58" width="32" height="3" rx="1.5" fill="#E2E8F0" />
      <circle cx="104" cy="72" r="14" fill="#0052CC" />
      <path d="M 104 78 v -12 M 99 71 l 5 -5 5 5" stroke="#fff" strokeWidth="2.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </Scene>
  );
}
