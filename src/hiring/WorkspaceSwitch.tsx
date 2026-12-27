import type { Persona } from '../lib/persona';
import { HiringIcon } from './icons';

export function WorkspaceSwitch({ persona, onSwitch }: { persona: Persona; onSwitch: (p: Persona) => void }) {
  const items = [
    { id: 'candidate' as const, label: 'My job search', icon: 'candidateWorkspace' as const },
    { id: 'employer' as const, label: 'Hiring', icon: 'employerWorkspace' as const },
  ];
  return (
    <div role="group" aria-label="Workspace" className="flex rounded-lg border border-[#E2E8F0] bg-[#F1F5F9] p-0.5">
      {items.map((i) => (
        <button
          key={i.id}
          data-testid={`workspace-${i.id}`}
          aria-pressed={persona === i.id}
          onClick={() => onSwitch(i.id)}
          className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap ${
            persona === i.id ? 'bg-white text-[#0F172A] shadow-sm' : 'text-[#475569] hover:text-[#0F172A]'
          }`}
        >
          <HiringIcon name={i.icon} size={13} /> {i.label}
        </button>
      ))}
    </div>
  );
}
