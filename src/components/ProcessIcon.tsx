import { motion } from 'framer-motion';
import { Loader2, CheckCircle2, AlertTriangle, XCircle, CircleDot, ChevronDown } from 'lucide-react';

export type ProcessState = 'idle' | 'active' | 'success' | 'warning' | 'error';

export function ProcessIcon({ state, size = 16 }: { state: ProcessState; size?: number }) {
  switch (state) {
    case 'active':
      return <Loader2 size={size} className="animate-spin text-[#0066CC]" />;
    case 'success':
      return (
        <motion.span
          initial={{ scale: 0.4, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 500, damping: 18 }}
          className="inline-flex"
        >
          <CheckCircle2 size={size} className="text-[#10B981]" />
        </motion.span>
      );
    case 'warning':
      return <AlertTriangle size={size} className="text-[#D97706]" />;
    case 'error':
      return <XCircle size={size} className="text-[#BE123C]" />;
    default:
      return <CircleDot size={size} className="text-[#5B6470]" />;
  }
}

export function RotatingChevron({ open, size = 14 }: { open: boolean; size?: number }) {
  return (
    <ChevronDown
      size={size}
      className={`text-[#5B6470] transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
    />
  );
}
