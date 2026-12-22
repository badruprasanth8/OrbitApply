import { useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';

type LowSpec = {
  lowSpec: boolean;
  reasons: string[];
  recommendation: string | null;
};

/** Amber low-spec hardware guardrail — shared by Step 1 and AI Lab. Renders nothing on ample hardware. */
export function LowSpecBanner({ testId = 'low-spec-banner' }: { testId?: string }) {
  const [lowSpec, setLowSpec] = useState<LowSpec | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('http://localhost:4177/api/system/resources')
      .then((r) => r.json())
      .then((json) => {
        if (!cancelled && json?.lowSpec?.lowSpec) setLowSpec(json.lowSpec);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  if (!lowSpec) return null;
  return (
    <div className="flex items-start gap-2.5 rounded-lg border border-[#F59E0B]/40 bg-[#FFFBEB] px-3 py-2.5" data-testid={testId}>
      <AlertTriangle size={15} className="text-[#B45309] shrink-0 mt-0.5" />
      <div>
        <div className="text-xs font-semibold text-[#B45309]">Low-Spec Hardware Notice</div>
        <div className="text-[11px] text-[#92400E] leading-relaxed">{lowSpec.recommendation}</div>
        <div className="text-[10px] text-[#B45309]/70 mt-0.5">{lowSpec.reasons.join(' · ')}</div>
      </div>
    </div>
  );
}
