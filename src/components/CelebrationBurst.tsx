import { useEffect, useMemo, useState } from 'react';

/** Celebration burst (#511): a small confetti beat for genuine completion
 *  moments — first scan of the session, first application submitted. Pure CSS,
 *  no dependencies, auto-dismisses, respects reduced-motion. The honesty rule
 *  applies here too: fire only on real completions, never on re-renders. */
export function CelebrationBurst({ label, onDone }: { label?: string; onDone?: () => void }) {
  const [leaving, setLeaving] = useState(false);
  const pieces = useMemo(
    () =>
      Array.from({ length: 28 }, (_, i) => ({
        angle: (i / 28) * 360 + Math.random() * 12,
        dist: 90 + Math.random() * 130,
        size: 5 + Math.random() * 6,
        delay: Math.random() * 0.15,
        color: ['#0052CC', '#10B981', '#F59E0B', '#8B5CF6', '#EC4899'][i % 5],
        round: i % 3 === 0,
      })),
    [],
  );

  useEffect(() => {
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const t1 = setTimeout(() => setLeaving(true), reduced ? 600 : 1500);
    const t2 = setTimeout(() => onDone?.(), reduced ? 900 : 1900);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, [onDone]);

  return (
    <div
      className={`fixed inset-0 z-[80] pointer-events-none flex items-start justify-center transition-opacity duration-400 ${leaving ? 'opacity-0' : 'opacity-100'}`}
      data-testid="celebration-burst"
      aria-hidden="true"
    >
      <style>{`
        @keyframes rs-confetti-fly {
          0% { transform: translate(0, 0) rotate(0deg) scale(1); opacity: 1; }
          100% { transform: translate(var(--dx), var(--dy)) rotate(var(--rot)) scale(0.6); opacity: 0; }
        }
        @media (prefers-reduced-motion: reduce) {
          .rs-confetti-piece { animation: none !important; opacity: 0; }
        }
      `}</style>
      <div className="relative mt-24">
        {pieces.map((p, i) => {
          const rad = (p.angle * Math.PI) / 180;
          const dx = Math.cos(rad) * p.dist;
          const dy = Math.sin(rad) * p.dist + 60;
          return (
            <span
              key={i}
              className={`rs-confetti-piece absolute left-0 top-0 ${p.round ? 'rounded-full' : 'rounded-[1px]'}`}
              style={{
                width: p.size,
                height: p.size,
                background: p.color,
                ['--dx' as string]: `${dx}px`,
                ['--dy' as string]: `${dy}px`,
                ['--rot' as string]: `${p.angle * 2}deg`,
                animation: `rs-confetti-fly ${1.1 + p.delay}s cubic-bezier(0.15, 0.6, 0.4, 1) ${p.delay}s forwards`,
              }}
            />
          );
        })}
        {label && (
          <div className="absolute -top-10 left-1/2 -translate-x-1/2 whitespace-nowrap bg-white border border-[#E2E8F0] shadow-lg rounded-full px-4 py-1.5 text-xs font-semibold text-[#0F172A] pointer-events-none">
            {label}
          </div>
        )}
      </div>
    </div>
  );
}
