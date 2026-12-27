import { useState } from 'react';
import type { Persona } from '../lib/persona';
import { HiringIcon, type HiringIconName } from './icons';
import { WorkspaceSwitch } from './WorkspaceSwitch';

export type HiringPage = 'home' | 'projects' | 'jds' | 'people' | 'matches' | 'vendors' | 'audit' | 'settings';

const RAIL: Array<{ id: HiringPage; label: string; icon: HiringIconName }> = [
  { id: 'home', label: 'Overview', icon: 'home' },
  { id: 'projects', label: 'Projects', icon: 'projects' },
  { id: 'jds', label: 'JDs', icon: 'jds' },
  { id: 'people', label: 'People', icon: 'people' },
  { id: 'matches', label: 'Matches', icon: 'matches' },
  { id: 'vendors', label: 'Vendors', icon: 'vendors' },
  { id: 'audit', label: 'Audit log', icon: 'audit' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
];

export default function HiringApp({ onSwitch }: { onSwitch: (p: Persona) => void }) {
  const [page, setPage] = useState<HiringPage>('home');
  const current = RAIL.find((r) => r.id === page)!;
  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#F8FAFC] text-[#0F172A] font-sans">
      <header className="h-14 shrink-0 flex items-center gap-3 border-b border-[#E2E8F0] bg-white px-4">
        <span className="text-sm font-semibold">resume-scan</span>
        <WorkspaceSwitch persona="employer" onSwitch={onSwitch} />
      </header>
      <div className="flex-1 min-h-0 flex">
        <nav aria-label="Hiring sections" className="w-[104px] shrink-0 overflow-y-auto bg-[#F1F5F9] flex flex-col pt-1">
          {RAIL.map((r) => (
            <button
              key={r.id}
              data-testid={`hiring-rail-${r.id}`}
              aria-current={page === r.id ? 'page' : undefined}
              onClick={() => setPage(r.id)}
              className={`flex min-h-[72px] flex-col items-center justify-center gap-1.5 py-3 ${
                page === r.id ? 'bg-white text-[#0F172A]' : 'text-[#0F172A]/70 hover:text-[#0F172A]'
              }`}
            >
              <HiringIcon name={r.icon} size={25} />
              <span className="text-[10px] leading-tight">{r.label}</span>
            </button>
          ))}
        </nav>
        <main className="flex-1 min-w-0 overflow-auto p-6">
          <h1 className="text-lg font-semibold">{current.label}</h1>
        </main>
      </div>
    </div>
  );
}
