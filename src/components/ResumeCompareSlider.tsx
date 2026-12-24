import { useCallback, useEffect, useRef, useState } from 'react';
import type { ResumeProfile, ResumeDesignConfig } from '../types';
import { clampDesignConfig, DEFAULT_RESUME_DESIGN } from '../lib/resumeDesign';
import { ResumeSheetFrame } from './resume/ResumeSheetFrame';

/**
 * Before/After split-mirror slider — renders the previous revision (Before)
 * and current revision (After) of the same A4 resume aligned identically,
 * separated by a draggable vertical mirror handle. The Before layer is
 * clipped with `clip-path: inset(0 calc(100% - split) 0 0)` so dragging
 * reveals the After state underneath. Pointer-drag + arrow-key nudging.
 *
 * Must be rendered inside the scaled 794px A4 container — `invScale`
 * counter-scales the handle/badges so they stay crisp at any zoom.
 */
export function ResumeCompareSlider({
  before,
  after,
  beforeDesign,
  afterDesign,
  invScale,
}: {
  before: ResumeProfile;
  after: ResumeProfile;
  beforeDesign: ResumeDesignConfig;
  afterDesign: ResumeDesignConfig;
  invScale: number;
  /** retained in the call contract for backward compatibility — the mirror
      layers now hard-require opaque #FFFFFF regardless of the paper tint. */
  paper: string;
}) {
  const [split, setSplit] = useState(50);
  const containerRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  const updateFromClientX = useCallback((clientX: number) => {
    const el = containerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSplit(Math.min(100, Math.max(0, pct)));
  }, []);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (draggingRef.current) updateFromClientX(e.clientX);
    };
    const onUp = () => { draggingRef.current = false; };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [updateFromClientX]);

  const bd = clampDesignConfig(beforeDesign ?? DEFAULT_RESUME_DESIGN);
  const ad = clampDesignConfig(afterDesign ?? DEFAULT_RESUME_DESIGN);

  return (
    <div
      ref={containerRef}
      className="absolute inset-0"
      data-testid="compare-slider"
      style={{ ['--split' as string]: `${split}%` }}
      onPointerDown={(e) => {
        draggingRef.current = true;
        updateFromClientX(e.clientX);
      }}
    >
      {/* AFTER — current revision, base layer (revealed on the right).
          Opaque white is load-bearing: any translucency would let the clipped
          BEFORE layer ghost through where they overlap. */}
      <div className="absolute inset-0" style={{ background: '#FFFFFF' }} data-testid="compare-after-layer">
        <ResumeSheetFrame profile={after} design={ad} />
      </div>

      {/* BEFORE — previous revision, clipped to the left of the split.
          Three cooperating guarantees against text bleed-over:
          1. opaque #FFFFFF — nothing underneath can ghost through
          2. strict clip-path inset — geometry is hard-clipped at the divider
          3. pointer-events:none + isolation — the layer can neither intercept
             drags nor let descendant stacking contexts escape the clip */}
      <div
        className="absolute inset-0"
        data-testid="compare-before-layer"
        style={{
          background: '#FFFFFF',
          clipPath: 'inset(0 calc(100% - var(--split)) 0 0)',
          pointerEvents: 'none',
          isolation: 'isolate',
        }}
      >
        <ResumeSheetFrame profile={before} design={bd} />
      </div>

      {/* corner badges — crisp at any zoom */}
      <div className="absolute top-3 left-0 z-20 pointer-events-none" style={{ transform: `scale(${invScale})`, transformOrigin: 'top left' }}>
        <span
          className="ml-3 inline-block px-2.5 py-1 rounded-md text-[10px] font-bold tracking-widest text-white"
          style={{ background: '#64748B' }}
          data-testid="before-badge"
        >
          BEFORE
        </span>
      </div>
      <div className="absolute top-3 right-0 z-20 pointer-events-none" style={{ transform: `scale(${invScale})`, transformOrigin: 'top right' }}>
        <span
          className="mr-3 inline-block px-2.5 py-1 rounded-md text-[10px] font-bold tracking-widest text-white"
          style={{ background: '#0052CC' }}
          data-testid="after-badge"
        >
          AFTER
        </span>
      </div>

      {/* mirror split handle */}
      <div
        className="absolute top-0 bottom-0 z-10"
        style={{ left: `calc(var(--split) - 1px)`, width: '2px', background: '#0052CC', boxShadow: '0 0 10px rgba(0,82,204,0.5)' }}
        data-testid="split-divider"
      />
      <button
        aria-label="Drag to compare before and after"
        data-testid="split-handle"
        className="absolute z-20 flex items-center justify-center rounded-full text-white cursor-ew-resize"
        style={{
          left: 'var(--split)',
          top: '50%',
          width: '34px',
          height: '34px',
          marginLeft: '-17px',
          marginTop: '-17px',
          background: '#0052CC',
          boxShadow: '0 4px 14px rgba(0,82,204,0.45)',
          fontSize: '13px',
          fontWeight: 700,
        }}
        onPointerDown={(e) => {
          e.stopPropagation();
          draggingRef.current = true;
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') { e.preventDefault(); setSplit((s) => Math.max(0, s - 2)); }
          if (e.key === 'ArrowRight') { e.preventDefault(); setSplit((s) => Math.min(100, s + 2)); }
        }}
      >
        ⇔
      </button>
    </div>
  );
}
