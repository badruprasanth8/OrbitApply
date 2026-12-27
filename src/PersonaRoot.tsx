import { lazy, Suspense, useCallback, useState } from 'react';
import App from './App';
import { initialPersona, rememberPersona, type Persona } from './lib/persona';
import { HiringIcon } from './hiring/icons';

const HiringApp = lazy(() => import('./hiring/HiringApp'));

export default function PersonaRoot() {
  const [persona, setPersona] = useState<Persona | null>(initialPersona);
  const [visited, setVisited] = useState<Persona[]>(persona ? [persona] : []);

  const open = useCallback((next: Persona, remember = true) => {
    if (remember) rememberPersona(next);
    setVisited((v) => (v.includes(next) ? v : [...v, next]));
    setPersona(next);
  }, []);

  if (!persona) return <WorkspaceChooser onChoose={open} />;

  // Both workspaces stay mounted once opened: unmounting App cancels its pending 1.2s autosave.
  return (
    <>
      {visited.includes('candidate') && (
        <div hidden={persona !== 'candidate'}><App active={persona === 'candidate'} onSwitchWorkspace={open} /></div>
      )}
      {visited.includes('employer') && (
        <div hidden={persona !== 'employer'}>
          <Suspense fallback={<p className="p-6 text-sm text-[#475569]">Opening hiring workspace…</p>}>
            <HiringApp onSwitch={open} />
          </Suspense>
        </div>
      )}
    </>
  );
}

function WorkspaceChooser({ onChoose }: { onChoose: (p: Persona, remember: boolean) => void }) {
  const [remember, setRemember] = useState(true);
  const cards = [
    { id: 'candidate' as const, icon: 'candidateWorkspace' as const, title: 'My job search', text: 'Build your resume, find jobs and track applications.' },
    { id: 'employer' as const, icon: 'employerWorkspace' as const, title: 'Hiring', text: 'Manage projects, teams and vendors, and match resumes to JDs.' },
  ];
  return (
    <main className="min-h-screen flex flex-col items-center justify-center gap-6 bg-[#F8FAFC] p-6 text-[#0F172A]">
      <h1 className="text-xl font-semibold">What do you want to do?</h1>
      <div className="grid w-full max-w-2xl gap-4 sm:grid-cols-2">
        {cards.map((c) => (
          <button
            key={c.id}
            data-testid={`choose-${c.id}`}
            onClick={() => onChoose(c.id, remember)}
            className="surface-card p-6 text-left hover:border-[#0052CC] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#0052CC]"
          >
            <HiringIcon name={c.icon} size={28} className="text-[#0052CC]" />
            <span className="mt-4 block text-base font-semibold">{c.title}</span>
            <span className="mt-1 block text-sm text-[#475569]">{c.text}</span>
          </button>
        ))}
      </div>
      <label className="flex items-center gap-2 text-sm text-[#475569]">
        <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Remember my choice
      </label>
    </main>
  );
}
