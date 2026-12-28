import { Fragment, useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from 'react';

// expiresAt comes back ISO from the API; older sqlite rows may surface as 'YYYY-MM-DD HH:MM:SS'.
function expiryDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const raw = String(value);
  const date = new Date(raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}
import { downloadHiringCsv, hiringJson, hiringRequest } from './api';
import CockpitPage from './Cockpit';
import { HiringIcon } from './icons';
import type {
  Candidate, Client, Gates, HiringAudit, HiringList, HiringMatch, HiringPage, HiringStatus, MatchExplanation,
  Project, Requisition, Requirement, Submission, Team, Vendor,
} from './types';

type PageProps = {
  page: HiringPage;
  onNavigate: (page: HiringPage, requisitionId?: string) => void;
  hideNames: boolean;
  setHideNames: (value: boolean) => void;
  status: HiringStatus;
  initialRequisitionId?: string;
  initialProjectId?: string;
  initialTab?: 'all' | 'duplicates';
};

const inputClass = 'w-full rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-sm text-[#0F172A] outline-none focus:border-[#0052CC] focus:ring-2 focus:ring-[#0052CC]/15';
const buttonClass = 'inline-flex items-center justify-center gap-2 rounded-md border border-[#CBD5E1] bg-white px-3 py-2 text-sm font-medium text-[#0F172A] hover:border-[#0052CC] disabled:cursor-not-allowed disabled:opacity-50';
const primaryClass = 'inline-flex items-center justify-center gap-2 rounded-md bg-[#0052CC] px-3 py-2 text-sm font-medium text-white hover:bg-[#0747A6] disabled:cursor-not-allowed disabled:opacity-50';
const mutedClass = 'text-sm text-[#475569]';
const cardClass = 'surface-card p-4';
const stageOptions: Submission['stage'][] = ['received', 'shortlisted', 'interview', 'offer', 'placed', 'rejected', 'withdrawn'];

function ErrorLine({ error }: { error: string }) {
  return <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-[#B91C1C]">{error}</p>;
}

function LoadingLine({ label = 'Loading' }: { label?: string }) {
  return <p className="flex items-center gap-2 text-sm text-[#475569]"><HiringIcon name="busy" className="animate-spin" />{label}…</p>;
}

function EmptyState({ title, action, onAction }: { title: string; action: string; onAction?: () => void }) {
  return (
    <div className="flex flex-col items-start gap-2 rounded-md border border-dashed border-[#CBD5E1] p-5">
      <p className="text-sm text-[#475569]">{title}</p>
      {onAction && <button type="button" className={buttonClass} onClick={onAction}><HiringIcon name="add" />{action}</button>}
    </div>
  );
}

function candidateLabel(id: string) {
  return `Candidate ${id.replace(/^cand_/, '').slice(0, 8)}`;
}

function PageTitle({ title, description }: { title: string; description?: string }) {
  return <div className="mb-4"><h1 className="text-lg font-semibold">{title}</h1>{description && <p className={`mt-1 ${mutedClass}`}>{description}</p>}</div>;
}

function json(method: string, body?: unknown) {
  return hiringJson(method, body);
}

function OverviewPage({ onNavigate }: PageProps) {
  const [overview, setOverview] = useState<{
    clients: number; activeProjects: number; openRequisitions: number; openings: number; candidates: number;
    submissionsByStage: Record<string, number>; pendingDuplicates: number; requisitionsNeedingMatch: number;
  } | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void hiringRequest<typeof overview>('/overview').then((value) => {
      if (active) setOverview(value);
    }).catch((cause: Error) => { if (active) setError(cause.message); });
    return () => { active = false; };
  }, []);
  if (error) return <ErrorLine error={error} />;
  if (!overview) return <LoadingLine label="Loading overview" />;
  const stats = [
    ['Clients', overview.clients],
    ['Active projects', overview.activeProjects],
    ['Open JDs', overview.openRequisitions],
    ['Openings', overview.openings],
    ['People', overview.candidates],
    ['Submissions', Object.values(overview.submissionsByStage).reduce((sum, count) => sum + count, 0)],
  ];
  return (
    <div className="space-y-5">
      <PageTitle title="Hiring overview" description="A local view of projects, open roles, and resume-to-JD evidence." />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {stats.map(([label, value]) => (
          <div key={label} className={`${cardClass} min-h-24`}>
            <p className="text-xs font-medium uppercase tracking-wide text-[#475569]">{label}</p>
            <p className="mt-2 text-2xl font-semibold tabular-nums">{value}</p>
          </div>
        ))}
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <button type="button" className={`${cardClass} text-left hover:border-[#0052CC]`} onClick={() => onNavigate('people', 'duplicates')}>
          <p className="font-semibold">Possible duplicates: {overview.pendingDuplicates}</p>
          <p className={`mt-1 ${mutedClass}`}>Review one-signal identity matches before combining records.</p>
        </button>
        <button type="button" className={`${cardClass} text-left hover:border-[#0052CC]`} onClick={() => onNavigate('matches')}>
          <p className="font-semibold">JDs needing a match run: {overview.requisitionsNeedingMatch}</p>
          <p className={`mt-1 ${mutedClass}`}>Scores are based on explicit requirements found in resume text.</p>
        </button>
      </div>
    </div>
  );
}

function ProjectsPage({ onNavigate }: PageProps) {
  const [clients, setClients] = useState<Client[]>([]);
  const [clientQuery, setClientQuery] = useState('');
  const [projectQuery, setProjectQuery] = useState('');
  const [selectedClient, setSelectedClient] = useState('');
  const [projects, setProjects] = useState<Project[]>([]);
  const [teamsByProject, setTeamsByProject] = useState<Record<string, Team[]>>({});
  const [jdCounts, setJdCounts] = useState<Record<string, number>>({});
  const [expandedProject, setExpandedProject] = useState('');
  const [newClient, setNewClient] = useState('');
  const [newProject, setNewProject] = useState('');
  const [newTeam, setNewTeam] = useState<Record<string, string>>({});
  const [editingTeamId, setEditingTeamId] = useState('');
  const [editingTeamName, setEditingTeamName] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const refreshClients = async () => {
    const result = await hiringRequest<HiringList<Client>>(`/clients?q=${encodeURIComponent(clientQuery)}&includeArchived=${showArchived ? '1' : '0'}&limit=100`);
    setClients(result.items);
    if (!selectedClient && result.items[0]) setSelectedClient(result.items[0].id);
  };
  useEffect(() => {
    let active = true;
    setLoading(true);
    void hiringRequest<HiringList<Client>>(`/clients?q=${encodeURIComponent(clientQuery)}&includeArchived=${showArchived ? '1' : '0'}&limit=100`)
      .then((result) => { if (active) { setClients(result.items); if (!selectedClient && result.items[0]) setSelectedClient(result.items[0].id); } })
      .catch((cause: Error) => { if (active) setError(cause.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [clientQuery, showArchived]);
  useEffect(() => {
    if (!selectedClient) { setProjects([]); return; }
    let active = true;
    const query = new URLSearchParams({ clientId: selectedClient, q: projectQuery, includeArchived: showArchived ? '1' : '0', limit: '100' });
    if (statusFilter) query.set('status', statusFilter);
    void hiringRequest<HiringList<Project>>(`/projects?${query}`).then((result) => {
      if (active) setProjects(result.items);
    }).catch((cause: Error) => { if (active) setError(cause.message); });
    return () => { active = false; };
  }, [selectedClient, projectQuery, statusFilter, showArchived]);
  useEffect(() => {
    if (!expandedProject) return;
    void hiringRequest<HiringList<Team>>(`/teams?projectId=${encodeURIComponent(expandedProject)}&includeArchived=${showArchived ? '1' : '0'}&limit=100`)
      .then((result) => setTeamsByProject((items) => ({ ...items, [expandedProject]: result.items })))
      .catch((cause: Error) => setError(cause.message));
  }, [showArchived]);
  const addClient = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    try {
      const result = await hiringRequest<{ client: Client }>('/clients', json('POST', { name: newClient }));
      setNewClient('');
      await refreshClients();
      setSelectedClient(result.client.id);
    } catch (cause) { setError((cause as Error).message); }
  };
  const addProject = async (event: FormEvent) => {
    event.preventDefault();
    setError('');
    try {
      await hiringRequest('/projects', json('POST', { clientId: selectedClient, name: newProject }));
      setNewProject('');
      const result = await hiringRequest<HiringList<Project>>(`/projects?clientId=${encodeURIComponent(selectedClient)}&includeArchived=${showArchived ? '1' : '0'}&limit=100`);
      setProjects(result.items);
    } catch (cause) { setError((cause as Error).message); }
  };
  const toggleProject = async (project: Project) => {
    if (expandedProject === project.id) { setExpandedProject(''); return; }
    setExpandedProject(project.id);
    try {
      const [teamResult, jdResult] = await Promise.all([
        hiringRequest<HiringList<Team>>(`/teams?projectId=${encodeURIComponent(project.id)}&includeArchived=${showArchived ? '1' : '0'}&limit=100`),
        hiringRequest<{ items: Requisition[] }>(`/requisitions?projectId=${encodeURIComponent(project.id)}`),
      ]);
      setTeamsByProject((items) => ({ ...items, [project.id]: teamResult.items }));
      setJdCounts((items) => ({ ...items, [project.id]: jdResult.items.length }));
    } catch (cause) { setError((cause as Error).message); }
  };
  const addTeam = async (event: FormEvent, projectId: string) => {
    event.preventDefault();
    try {
      await hiringRequest('/teams', json('POST', { projectId, name: newTeam[projectId] ?? '' }));
      const result = await hiringRequest<HiringList<Team>>(`/teams?projectId=${encodeURIComponent(projectId)}&includeArchived=${showArchived ? '1' : '0'}&limit=100`);
      setTeamsByProject((items) => ({ ...items, [projectId]: result.items }));
      setNewTeam((items) => ({ ...items, [projectId]: '' }));
    } catch (cause) { setError((cause as Error).message); }
  };
  const renameTeam = async (event: FormEvent, team: Team) => {
    event.preventDefault();
    try {
      const result = await hiringRequest<{ team: Team }>(`/teams/${team.id}`, json('PATCH', { name: editingTeamName }));
      setTeamsByProject((items) => ({
        ...items,
        [team.projectId]: (items[team.projectId] ?? []).map((item) => item.id === team.id ? result.team : item),
      }));
      setEditingTeamId('');
      setEditingTeamName('');
    } catch (cause) { setError((cause as Error).message); }
  };
  const archive = async (collection: string, id: string, archived: boolean) => {
    try {
      const result = await hiringRequest<{ project?: Project; team?: Team }>(`/${collection}/${id}`, json('PATCH', { archived }));
      if (showArchived && collection === 'projects') {
        setProjects((items) => items.map((item) => (item.id === id && result.project ? result.project : item)));
      } else if (showArchived && collection === 'teams') {
        setTeamsByProject((all) => Object.fromEntries(Object.entries(all).map(([k, teams]) => [k, teams.map((t) => (t.id === id && result.team ? result.team : t))])));
      }
      if (!showArchived && collection === 'projects') {
        setProjects((items) => items.filter((item) => item.id !== id));
      } else if (!showArchived && collection === 'teams' && selectedClient) {
        const next = { ...teamsByProject };
        for (const key of Object.keys(next)) next[key] = next[key].filter((team) => team.id !== id);
        setTeamsByProject(next);
      }
    } catch (cause) { setError((cause as Error).message); }
  };
  if (loading && !clients.length) return <LoadingLine label="Loading clients" />;
  return (
    <div className="space-y-4">
      <PageTitle title="Projects" description="Organise clients, projects, teams, and their job descriptions." />
      {error && <ErrorLine error={error} />}
      <div className="grid gap-4 lg:grid-cols-[minmax(230px,0.8fr)_minmax(0,2fr)]">
        <section className={cardClass}>
          <label className="mb-2 block text-sm font-medium" htmlFor="client-search">Search clients</label>
          <input id="client-search" className={inputClass} placeholder="Client name" value={clientQuery} onChange={(event) => setClientQuery(event.target.value)} />
          <form className="mt-3 flex gap-2" onSubmit={addClient}>
            <label className="sr-only" htmlFor="new-client">New client name</label>
            <input id="new-client" className={inputClass} placeholder="Add a client" value={newClient} onChange={(event) => setNewClient(event.target.value)} />
            <button className={primaryClass} type="submit" aria-label="Add client"><HiringIcon name="add" /></button>
          </form>
          <div className="mt-4 space-y-1">
            {clients.map((client) => (
              <button key={client.id} className={`flex w-full items-center gap-2 rounded-md px-3 py-2 text-left text-sm ${selectedClient === client.id ? 'bg-[#EAF2FF] text-[#0052CC]' : 'hover:bg-[#F1F5F9]'}`} onClick={() => setSelectedClient(client.id)}>
                <HiringIcon name="client" />{client.name}
              </button>
            ))}
            {!clients.length && <EmptyState title="No clients yet." action="Add a client" onAction={() => document.getElementById('new-client')?.focus()} />}
          </div>
        </section>
        <section className={cardClass}>
          <div className="mb-3 flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label className="mb-1 block text-sm font-medium" htmlFor="project-search">Search projects</label>
              <input id="project-search" className={inputClass} placeholder="Project name" value={projectQuery} onChange={(event) => setProjectQuery(event.target.value)} />
            </div>
            <label className="text-sm font-medium">Status
              <select className={`${inputClass} mt-1`} value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                <option value="">All statuses</option><option value="active">Active</option><option value="on_hold">On hold</option><option value="closed">Closed</option>
              </select>
            </label>
            <label className="flex items-center gap-2 pb-2 text-sm font-medium"><input type="checkbox" checked={showArchived} onChange={(event) => setShowArchived(event.target.checked)} />Show archived</label>
          </div>
          <form className="mb-4 flex gap-2" onSubmit={addProject}>
            <label className="sr-only" htmlFor="new-project">New project name</label>
            <input id="new-project" className={inputClass} placeholder="Add a project to this client" value={newProject} onChange={(event) => setNewProject(event.target.value)} disabled={!selectedClient} />
            <button className={primaryClass} type="submit" disabled={!selectedClient}>Add project</button>
          </form>
          {!selectedClient && <EmptyState title="Choose a client to view projects." action="Add a client" />}
          {selectedClient && !projects.length && <EmptyState title="No projects match this view." action="Add a project" />}
          <div className="space-y-3">
            {projects.map((project) => (
              <article key={project.id} className="rounded-md border border-[#E2E8F0]">
                <div className="flex flex-wrap items-center justify-between gap-2 p-3">
                  <button type="button" aria-expanded={expandedProject === project.id} aria-controls={`project-teams-${project.id}`} className="flex items-center gap-2 text-left font-medium" onClick={() => void toggleProject(project)}>
                    <HiringIcon name="open" className={expandedProject === project.id ? 'rotate-90' : ''} />
                    {project.name}<span className="text-xs font-normal text-[#475569]">{project.status.replace('_', ' ')}</span>{project.archivedAt && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs text-[#B45309]">Archived</span>}
                  </button>
                  <div className="flex items-center gap-2">
                    <button type="button" className={buttonClass} onClick={() => onNavigate('jds', project.id)}>JDs ({jdCounts[project.id] ?? '…'})</button>
                    <button type="button" className={buttonClass} onClick={() => void archive('projects', project.id, !project.archivedAt)}><HiringIcon name="archive" />{project.archivedAt ? 'Unarchive' : 'Archive'}</button>
                  </div>
                </div>
                {expandedProject === project.id && (
                  <div id={`project-teams-${project.id}`} className="border-t border-[#E2E8F0] bg-[#F8FAFC] p-3">
                    <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#475569]">Teams</p>
                    {(teamsByProject[project.id] ?? []).map((team) => (
                      <div key={team.id} className="mb-2 flex items-center justify-between gap-3 rounded-md bg-white px-3 py-2 text-sm">
                        {editingTeamId === team.id ? (
                          <form className="flex flex-1 gap-2" onSubmit={(event) => void renameTeam(event, team)}>
                            <label className="sr-only" htmlFor={`rename-team-${team.id}`}>Team name</label>
                            <input id={`rename-team-${team.id}`} className={inputClass} value={editingTeamName} onChange={(event) => setEditingTeamName(event.target.value)} required />
                            <button type="submit" className={buttonClass}>Save</button>
                            <button type="button" className={buttonClass} onClick={() => setEditingTeamId('')}>Cancel</button>
                          </form>
                        ) : (
                          <span className="flex items-center gap-2"><HiringIcon name="team" />{team.name}{team.leadName && <span className="text-[#475569]">· {team.leadName}</span>}</span>
                        )}
                        {editingTeamId !== team.id && <button type="button" className={buttonClass} onClick={() => { setEditingTeamId(team.id); setEditingTeamName(team.name); }}>Rename</button>}
                        {team.archivedAt && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs text-[#B45309]">Archived</span>}
                        <button type="button" className={buttonClass} onClick={() => void archive('teams', team.id, !team.archivedAt)}><HiringIcon name="archive" />{team.archivedAt ? 'Unarchive' : 'Archive'}</button>
                      </div>
                    ))}
                    <form className="mt-2 flex gap-2" onSubmit={(event) => void addTeam(event, project.id)}>
                      <label className="sr-only" htmlFor={`new-team-${project.id}`}>New team name</label>
                      <input id={`new-team-${project.id}`} className={inputClass} placeholder="Add a team" value={newTeam[project.id] ?? ''} onChange={(event) => setNewTeam((items) => ({ ...items, [project.id]: event.target.value }))} />
                      <button type="submit" className={buttonClass}><HiringIcon name="add" />Add team</button>
                    </form>
                    <p className="mt-2 text-xs text-[#475569]">{jdCounts[project.id] ?? 0} JDs in this project.</p>
                  </div>
                )}
              </article>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

type RequisitionList = { items: Requisition[] };
type RequirementsDraft = Requirement[];

function JdsPage({ onNavigate, initialRequisitionId, initialProjectId }: PageProps) {
  const [items, setItems] = useState<Requisition[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [teams, setTeams] = useState<Team[]>([]);
  const [q, setQ] = useState('');
  const [projectFilter, setProjectFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [jdSort, setJdSort] = useState<'default' | 'title' | 'created' | 'status'>('default');
  const [selected, setSelected] = useState<Requisition | null>(null);
  const [suggested, setSuggested] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [projectId, setProjectId] = useState('');
  const [teamId, setTeamId] = useState('');
  const [openings, setOpenings] = useState(1);
  const [status, setStatus] = useState<Requisition['status']>('draft');
  const [jdText, setJdText] = useState('');
  const [requirements, setRequirements] = useState<RequirementsDraft>([]);
  const [rateAmount, setRateAmount] = useState('');
  const [rateCurrency, setRateCurrency] = useState('USD');
  const [ratePeriod, setRatePeriod] = useState<'hour' | 'day' | 'month' | 'year'>('hour');
  const [workAuthorization, setWorkAuthorization] = useState('');
  const [locations, setLocations] = useState('');
  const [availableBy, setAvailableBy] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const initialJdLoaded = useRef('');
  const refresh = async () => {
    const query = new URLSearchParams({ q, ...(projectFilter ? { projectId: projectFilter } : {}), ...(statusFilter ? { status: statusFilter } : {}) });
    const result = await hiringRequest<RequisitionList>(`/requisitions?${query}`);
    setItems(result.items);
  };
  useEffect(() => {
    let active = true;
    setLoading(true);
    void Promise.all([
      hiringRequest<RequisitionList>('/requisitions'),
      hiringRequest<HiringList<Project>>('/projects?limit=100'),
    ]).then(([reqs, projectResult]) => {
      if (active) { setItems(reqs.items); setProjects(projectResult.items); }
    }).catch((cause: Error) => { if (active) setError(cause.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    let active = true;
    const query = new URLSearchParams({ q, ...(projectFilter ? { projectId: projectFilter } : {}), ...(statusFilter ? { status: statusFilter } : {}) });
    void hiringRequest<RequisitionList>(`/requisitions?${query}`).then((result) => { if (active) setItems(result.items); })
      .catch((cause: Error) => { if (active) setError(cause.message); });
    return () => { active = false; };
  }, [q, projectFilter, statusFilter]);
  useEffect(() => {
    if (!projectId) { setTeams([]); return; }
    void hiringRequest<HiringList<Team>>(`/teams?projectId=${encodeURIComponent(projectId)}&limit=100`)
      .then((result) => setTeams(result.items)).catch((cause: Error) => setError(cause.message));
  }, [projectId]);
  useEffect(() => {
    if (initialProjectId) setProjectFilter(initialProjectId);
  }, [initialProjectId]);
  useEffect(() => {
    if (!initialRequisitionId || !items.length || initialJdLoaded.current === initialRequisitionId) return;
    const match = items.find((item) => item.id === initialRequisitionId);
    if (match) {
      initialJdLoaded.current = initialRequisitionId;
      void selectJd(match);
    }
  }, [initialRequisitionId, items]);
  const reopenJd = async (item: Requisition) => {
    try {
      await hiringRequest(`/requisitions/${item.id}`, json('PATCH', { status: 'open' }));
      await refresh();
    } catch (cause) { setError((cause as Error).message); }
  };
  const selectJd = async (item: Requisition) => {
    try {
      const result = await hiringRequest<{ requisition: Requisition }>(`/requisitions/${item.id}`);
      const req = result.requisition;
      setSelected(req); setTitle(req.title); setProjectId(req.projectId); setTeamId(req.teamId ?? '');
      setOpenings(req.openings); setStatus(req.status); setJdText(req.jdText); setRequirements(req.requirements);
      setSuggested(false);
      setRateAmount(req.gates.maxRate?.amount?.toString() ?? '');
      setRateCurrency(req.gates.maxRate?.currency ?? 'USD'); setRatePeriod(req.gates.maxRate?.period ?? 'hour');
      setWorkAuthorization(req.gates.workAuthorization?.join(', ') ?? '');
      setLocations(req.gates.locations?.join(', ') ?? ''); setAvailableBy(req.gates.availableBy ?? '');
      setFormOpen(true);
    } catch (cause) { setError((cause as Error).message); }
  };
  const createJd = async (event: FormEvent) => {
    event.preventDefault(); setError('');
    try {
      const result = await hiringRequest<{ requisition: Requisition; suggested: boolean }>('/requisitions', json('POST', {
        projectId, title, jdText, openings, ...(teamId ? { teamId } : {}),
      }));
      setSelected(result.requisition); setRequirements(result.requisition.requirements); setSuggested(result.suggested);
      setStatus('draft'); setFormOpen(true);
      await refresh();
    } catch (cause) { setError((cause as Error).message); }
  };
  const saveJd = async (event: FormEvent) => {
    event.preventDefault();
    if (!selected) return;
    setSaving(true); setError('');
    const gates: Gates = {
      ...(rateAmount ? { maxRate: { amount: Number(rateAmount), currency: rateCurrency, period: ratePeriod } } : {}),
      ...(workAuthorization.trim() ? { workAuthorization: workAuthorization.split(',').map((item) => item.trim()).filter(Boolean) } : {}),
      ...(locations.trim() ? { locations: locations.split(',').map((item) => item.trim()).filter(Boolean) } : {}),
      ...(availableBy ? { availableBy } : {}),
    };
    try {
      const result = await hiringRequest<{ requisition: Requisition }>(`/requisitions/${selected.id}`, json('PATCH', {
        title, teamId: teamId || null, openings, status, jdText, requirements, gates,
      }));
      setSelected(result.requisition); setSuggested(false);
      await refresh();
    } catch (cause) { setError((cause as Error).message); }
    finally { setSaving(false); }
  };
  const addRequirement = () => setRequirements((list) => [...list, { skill: '', level: 'must', aliases: [] }]);
  const updateRequirement = (index: number, patch: Partial<Requirement>) => setRequirements((list) => list.map((item, i) => i === index ? { ...item, ...patch } : item));
  const startNewJd = () => {
    setSelected(null); setSuggested(false); setTitle('');
    setProjectId(initialProjectId ?? projects[0]?.id ?? ''); setTeamId('');
    setOpenings(1); setStatus('draft'); setJdText(''); setRequirements([]);
    setRateAmount(''); setRateCurrency('USD'); setRatePeriod('hour');
    setWorkAuthorization(''); setLocations(''); setAvailableBy('');
    setError(''); setFormOpen(true);
  };
  const closeEditor = () => { setFormOpen(false); setSelected(null); setSuggested(false); };
  if (loading) return <LoadingLine label="Loading JDs" />;
  return (
    <div className="space-y-4">
      <PageTitle title="JDs" description="Review suggested requirements before running evidence-based matching." />
      {error && <ErrorLine error={error} />}
      {!formOpen ? (
        <section className={cardClass}>
          <div className="mb-4 grid gap-3 md:grid-cols-[1fr_1fr_auto]">
            <label className="text-sm font-medium">Search JDs
              <input className={`${inputClass} mt-1`} value={q} onChange={(event) => setQ(event.target.value)} placeholder="Title or description" />
            </label>
            <label className="text-sm font-medium">Project
              <select className={`${inputClass} mt-1`} value={projectFilter} onChange={(event) => setProjectFilter(event.target.value)}>
                <option value="">All projects</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
              </select>
            </label>
            <label className="text-sm font-medium">Status
              <select className={`${inputClass} mt-1`} value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                <option value="">All statuses</option>{['draft', 'open', 'on_hold', 'filled', 'closed'].map((value) => <option key={value}>{value}</option>)}
              </select>
            </label>
          </div>
          <button className={`${primaryClass} mb-4`} type="button" onClick={startNewJd}><HiringIcon name="add" />New JD</button>
          <div className="mb-3 flex items-center gap-2 text-sm">
            <span className="text-[#475569]">Sort:</span>
            {([['default', 'Drafts first'], ['created', 'Newest created'], ['title', 'Title'], ['status', 'Status']] as const).map(([key, label]) => (
              <button key={key} type="button" className={jdSort === key ? primaryClass : buttonClass} onClick={() => setJdSort(key)}>{label}</button>
            ))}
          </div>
          {!items.length ? <EmptyState title="No JDs match this view." action="Create a JD" onAction={startNewJd} /> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-left text-sm">
                <thead className="border-b border-[#E2E8F0] text-xs uppercase text-[#475569]"><tr><th className="p-2">Title</th><th className="p-2">Client / project / team</th><th className="p-2">Status</th><th className="p-2">Openings</th><th className="p-2">Submissions</th><th className="p-2">Matches</th><th className="p-2">Created</th><th /></tr></thead>
                <tbody>{[...items].sort((x, y) => {
                  if (jdSort === 'title') return x.title.localeCompare(y.title);
                  if (jdSort === 'created') return String(y.createdAt ?? '').localeCompare(String(x.createdAt ?? ''));
                  if (jdSort === 'status') return x.status.localeCompare(y.status);
                  const draftX = x.status === 'draft' ? 0 : 1;
                  const draftY = y.status === 'draft' ? 0 : 1;
                  return draftX - draftY || String(y.updatedAt ?? '').localeCompare(String(x.updatedAt ?? ''));
                }).map((item) => <tr key={item.id} className="border-b border-[#E2E8F0] last:border-0">
                  <td className="p-2 font-medium">{item.title}</td><td className="p-2 text-[#475569]">{item.clientName} / {item.projectName}{item.teamName ? ` / ${item.teamName}` : ''}</td>
                  <td className="p-2 capitalize">{item.status.replace('_', ' ')}</td><td className="p-2">{item.openings}</td><td className="p-2">{item.submissionCount ?? 0}{(item.submissionCount ?? 0) === 0 && item.status === 'open' && <span className="ml-1 rounded bg-amber-100 px-1 py-0.5 text-xs text-[#B45309]">none yet</span>}</td>
                  <td className="p-2">{item.matchesFresh ? 'Fresh' : 'Needs run'}</td><td className="p-2 whitespace-nowrap">{item.createdAt ? new Date(item.createdAt).toLocaleDateString() : '—'}</td>
                  <td className="p-2 whitespace-nowrap"><button type="button" className={buttonClass} onClick={() => void selectJd(item)}>Edit</button>{(item.status === 'closed' || item.status === 'filled') && <button type="button" className={`${buttonClass} ml-1`} onClick={() => void reopenJd(item)}>Reopen</button>}</td>
                </tr>)}</tbody>
              </table>
            </div>
          )}
        </section>
      ) : (
        <form className={`${cardClass} space-y-4`} onSubmit={selected ? saveJd : createJd}>
          <div className="flex items-center justify-between gap-3"><h3 className="font-semibold">{selected ? 'Edit JD' : 'New JD'}</h3><button type="button" className={buttonClass} onClick={closeEditor}>Back to JDs</button></div>
          {suggested && <p className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-[#0052CC]">Suggested from the JD text — review before matching.</p>}
          <div className="grid gap-3 md:grid-cols-2">
            <label className="text-sm font-medium">Title<input className={`${inputClass} mt-1`} value={title} onChange={(event) => setTitle(event.target.value)} required /></label>
            <label className="text-sm font-medium">Project<select className={`${inputClass} mt-1`} value={projectId} onChange={(event) => setProjectId(event.target.value)} required disabled={Boolean(selected)}><option value="">Select project</option>{projects.map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}</select>{selected && <span className={`mt-1 block ${mutedClass}`}>A JD&apos;s project can&apos;t be changed after it is created.</span>}</label>
            <label className="text-sm font-medium">Team<select className={`${inputClass} mt-1`} value={teamId} onChange={(event) => setTeamId(event.target.value)}><option value="">No team</option>{teams.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}</select></label>
            <label className="text-sm font-medium">Openings<input type="number" min="1" className={`${inputClass} mt-1`} value={openings} onChange={(event) => setOpenings(Number(event.target.value))} /></label>
            {selected && <label className="text-sm font-medium">Status<select className={`${inputClass} mt-1`} value={status} onChange={(event) => setStatus(event.target.value as Requisition['status'])}>{['draft', 'open', 'on_hold', 'filled', 'closed'].map((value) => <option key={value}>{value}</option>)}</select></label>}
          </div>
          <label className="block text-sm font-medium">JD text<textarea className={`${inputClass} mt-1 min-h-36`} value={jdText} onChange={(event) => setJdText(event.target.value)} required /></label>
          {selected && <section>
            <div className="mb-2 flex items-center justify-between"><h4 className="font-medium">Requirements</h4><button type="button" className={buttonClass} onClick={addRequirement}><HiringIcon name="add" />Add requirement</button></div>
            <div className="space-y-2">
              {requirements.map((requirement, index) => <div key={index} className="grid gap-2 rounded-md border border-[#E2E8F0] p-2 md:grid-cols-[1fr_130px_1fr_auto]">
                <label className="sr-only" htmlFor={`req-skill-${index}`}>Requirement skill</label><input id={`req-skill-${index}`} className={inputClass} value={requirement.skill} onChange={(event) => updateRequirement(index, { skill: event.target.value })} placeholder="Skill" />
                <label className="sr-only" htmlFor={`req-level-${index}`}>Requirement level</label><select id={`req-level-${index}`} className={inputClass} value={requirement.level} onChange={(event) => updateRequirement(index, { level: event.target.value as Requirement['level'] })}><option value="must">Must have</option><option value="nice">Nice to have</option></select>
                <label className="sr-only" htmlFor={`req-alias-${index}`}>Aliases, comma separated</label><input id={`req-alias-${index}`} className={inputClass} value={requirement.aliases?.join(', ') ?? ''} onChange={(event) => updateRequirement(index, { aliases: event.target.value.split(',').map((alias) => alias.trim()).filter(Boolean) })} placeholder="Aliases, comma separated" />
                <button type="button" className={buttonClass} aria-label="Remove requirement" onClick={() => setRequirements((list) => list.filter((_, i) => i !== index))}><HiringIcon name="remove" /></button>
              </div>)}
              {!requirements.length && <p className={mutedClass}>No requirements yet. Add requirements before matching.</p>}
            </div>
          </section>}
          {selected && <section className="space-y-3">
            <h4 className="font-medium">Gates</h4>
            <div className="grid gap-3 md:grid-cols-3">
              <label className="text-sm font-medium">Maximum rate<input type="number" min="0" step="0.01" className={`${inputClass} mt-1`} value={rateAmount} onChange={(event) => setRateAmount(event.target.value)} /></label>
              <label className="text-sm font-medium">Currency<input className={`${inputClass} mt-1`} value={rateCurrency} onChange={(event) => setRateCurrency(event.target.value)} /></label>
              <label className="text-sm font-medium">Rate period<select className={`${inputClass} mt-1`} value={ratePeriod} onChange={(event) => setRatePeriod(event.target.value as typeof ratePeriod)}>{['hour', 'day', 'month', 'year'].map((value) => <option key={value}>{value}</option>)}</select></label>
              <label className="text-sm font-medium">Allowed work authorisation<input className={`${inputClass} mt-1`} value={workAuthorization} onChange={(event) => setWorkAuthorization(event.target.value)} placeholder="US citizen, H1B" /></label>
              <label className="text-sm font-medium">Allowed locations<input className={`${inputClass} mt-1`} value={locations} onChange={(event) => setLocations(event.target.value)} placeholder="Remote, New York" /></label>
              <label className="text-sm font-medium">Available by<input type="date" className={`${inputClass} mt-1`} value={availableBy} onChange={(event) => setAvailableBy(event.target.value)} /></label>
            </div>
          </section>}
          <div className="flex flex-wrap gap-2">
            <button className={primaryClass} type="submit" disabled={saving}>{saving && <HiringIcon name="busy" className="animate-spin" />}{selected ? 'Save JD' : 'Create JD'}</button>
            {selected && <button className={buttonClass} type="button" onClick={() => onNavigate('matches', selected.id)}>Go to Matches</button>}
          </div>
        </form>
      )}
    </div>
  );
}

type UploadProgress = { name: string; status: string; injectionMarkers: string[]; error?: string };

async function fileBase64(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunk) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunk));
  }
  return btoa(binary);
}

function PeoplePage({ initialTab }: Pick<PageProps, 'initialTab'>) {
  const [tab, setTab] = useState<'all' | 'duplicates'>('all');
  const [q, setQ] = useState('');
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [duplicates, setDuplicates] = useState<Array<Record<string, unknown>>>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [requisitions, setRequisitions] = useState<Requisition[]>([]);
  const [vendorId, setVendorId] = useState('');
  const [requisitionId, setRequisitionId] = useState('');
  const [files, setFiles] = useState<UploadProgress[]>([]);
  const [selectedCandidate, setSelectedCandidate] = useState('');
  const [sort, setSort] = useState<'name' | 'newest' | 'oldest'>('name');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [showExpired, setShowExpired] = useState(false);
  const [expiryChoice, setExpiryChoice] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  useEffect(() => { if (initialTab) setTab(initialTab); }, [initialTab]);
  const peopleQuery = () => {
    const query = new URLSearchParams({ q, limit: '100', sort });
    if (dateFrom) query.set('uploadedAfter', dateFrom);
    if (dateTo) query.set('uploadedBefore', dateTo);
    if (showExpired) query.set('includeExpired', '1');
    return query;
  };
  const refresh = async () => {
    const result = await hiringRequest<HiringList<Candidate>>(`/candidates?${peopleQuery()}`);
    setCandidates(result.items);
    setNextCursor(result.nextCursor ?? null);
  };
  // The API pages at ≤100 rows — without following the cursor every candidate
  // past the first page is invisible in the list. Append pages explicitly.
  const loadMore = async () => {
    if (!nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const query = peopleQuery();
      query.set('cursor', nextCursor);
      const result = await hiringRequest<HiringList<Candidate>>(`/candidates?${query}`);
      setCandidates((items) => [...items, ...result.items]);
      setNextCursor(result.nextCursor ?? null);
    } catch (cause) { setError((cause as Error).message); }
    finally { setLoadingMore(false); }
  };
  const refreshDuplicates = async () => {
    const result = await hiringRequest<{ items: Array<Record<string, unknown>> }>('/duplicates');
    setDuplicates(result.items);
  };
  useEffect(() => {
    let active = true;
    setLoading(true);
    void Promise.all([
      hiringRequest<HiringList<Candidate>>('/candidates?limit=100'),
      hiringRequest<HiringList<Vendor>>('/vendors?limit=100'),
      hiringRequest<{ items: Requisition[] }>('/requisitions'),
      hiringRequest<{ items: Array<Record<string, unknown>> }>('/duplicates'),
    ]).then(([people, vendorResult, jdResult, dupResult]) => {
      if (active) {
        setCandidates(people.items); setNextCursor(people.nextCursor ?? null); setVendors(vendorResult.items); setRequisitions(jdResult.items); setDuplicates(dupResult.items);
      }
    }).catch((cause: Error) => { if (active) setError(cause.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    let active = true;
    void hiringRequest<HiringList<Candidate>>(`/candidates?${peopleQuery()}`).then((result) => { if (active) { setCandidates(result.items); setNextCursor(result.nextCursor ?? null); } })
      .catch((cause: Error) => { if (active) setError(cause.message); });
    return () => { active = false; };
  }, [q, sort, dateFrom, dateTo, showExpired]);
  const uploadFiles = async (selected: FileList | File[]) => {
    const uploads = Array.from(selected);
    if (!uploads.length) return;
    setBusy(true); setError('');
    setFiles(uploads.map((file) => ({ name: file.name, status: 'queued', injectionMarkers: [] })));
    let index = 0;
    const worker = async () => {
      while (index < uploads.length) {
        const current = index++;
        const file = uploads[current];
        setFiles((items) => items.map((item, i) => i === current ? { ...item, status: 'uploading' } : item));
        try {
          const base64 = await fileBase64(file);
          const result = await hiringRequest<{ status: string; injectionMarkers: string[] }>('/documents', json('POST', {
            fileName: file.name, base64, ...(vendorId ? { vendorId } : {}),
            ...(requisitionId ? { requisitionId } : {}),
            ...(expiryChoice ? { expiresInDays: Number(expiryChoice) } : {}),
          }));
          const status = result.status === 'review' ? 'possible duplicate' : result.status === 'duplicate-file' ? 'same file' : result.status;
          setFiles((items) => items.map((item, i) => i === current ? { ...item, status, injectionMarkers: result.injectionMarkers ?? [] } : item));
        } catch (cause) {
          setFiles((items) => items.map((item, i) => i === current ? { ...item, status: 'failed', error: (cause as Error).message } : item));
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(3, uploads.length) }, () => worker()));
    try { await Promise.all([refresh(), refreshDuplicates()]); }
    catch (cause) { setError((cause as Error).message); }
    setBusy(false);
  };
  const onDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    void uploadFiles(event.dataTransfer.files);
  };
  const resolveDuplicate = async (documentId: string, action: 'merge' | 'keep') => {
    try {
      await hiringRequest(`/duplicates/${documentId}/${action}`, json('POST'));
      await Promise.all([refreshDuplicates(), refresh()]);
    } catch (cause) { setError((cause as Error).message); }
  };
  if (loading) return <LoadingLine label="Loading people" />;
  return (
    <div className="space-y-4">
      <PageTitle title="People" description="Upload resumes (PDF, DOCX, TXT or images), review possible duplicates, and manage candidate facts." />
      {error && <ErrorLine error={error} />}
      <section className={cardClass}>
        <div className="mb-3 flex items-center gap-2"><HiringIcon name="upload" /><h3 className="font-semibold">Upload resumes</h3></div>
        <div className="grid gap-3 md:grid-cols-3">
          <label className="text-sm font-medium">Vendor (optional)<select className={`${inputClass} mt-1`} value={vendorId} onChange={(event) => setVendorId(event.target.value)}><option value="">No vendor</option>{vendors.map((vendor) => <option key={vendor.id} value={vendor.id}>{vendor.name}</option>)}</select></label>
          <label className="text-sm font-medium">JD (optional)<select className={`${inputClass} mt-1`} value={requisitionId} onChange={(event) => setRequisitionId(event.target.value)}><option value="">No JD</option>{requisitions.map((jd) => <option key={jd.id} value={jd.id}>{jd.title}</option>)}</select></label>
          <label className="text-sm font-medium">Resume expiry<select className={`${inputClass} mt-1`} value={expiryChoice} onChange={(event) => setExpiryChoice(event.target.value)}><option value="">Never expires</option><option value="7">7 days (temp)</option><option value="30">30 days</option><option value="90">90 days</option></select></label>
        </div>
        <div
          className="mt-3 rounded-md border-2 border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-5 text-center"
          onDragOver={(event) => event.preventDefault()} onDrop={onDrop}
        >
          <p className="text-sm text-[#475569]">Drop resumes here, or choose files. One file is sent per request; at most three requests run at once.</p>
          <label className={`${buttonClass} mt-3 cursor-pointer`}>
            <HiringIcon name="upload" />Choose resumes
            <input className="sr-only" type="file" multiple accept=".pdf,.docx,.txt,.png,.jpg,.jpeg,.webp" disabled={busy} onChange={(event) => { if (event.target.files) void uploadFiles(event.target.files); event.target.value = ''; }} />
          </label>
        </div>
        {files.length > 0 && <ul className="mt-3 space-y-2" aria-live="polite">
          {files.map((file, index) => <li key={`${file.name}-${index}`} className="flex flex-wrap items-start justify-between gap-2 rounded-md border border-[#E2E8F0] px-3 py-2 text-sm">
            <span className="font-medium">{file.name}</span>
            <span className={file.status === 'failed' ? 'text-[#B91C1C]' : 'text-[#475569]'}>{file.status}{file.error ? `: ${file.error}` : ''}</span>
            {file.injectionMarkers.length > 0 && <span className="flex w-full items-center gap-1 text-amber-700"><HiringIcon name="injection" />Review {file.injectionMarkers.length} instruction-like line(s) in the resume.</span>}
          </li>)}
        </ul>}
      </section>
      <div className="flex gap-2" role="tablist" aria-label="People views">
        <button type="button" role="tab" aria-selected={tab === 'all'} className={tab === 'all' ? primaryClass : buttonClass} onClick={() => setTab('all')}>All people</button>
        <button type="button" role="tab" aria-selected={tab === 'duplicates'} className={tab === 'duplicates' ? primaryClass : buttonClass} onClick={() => { setTab('duplicates'); void refreshDuplicates(); }}>Possible duplicates ({duplicates.length})</button>
      </div>
      {tab === 'all' ? (
        <section className={cardClass}>
          <label className="mb-3 block text-sm font-medium" htmlFor="people-search">Search people or resume text</label>
          <input id="people-search" className={inputClass} placeholder="Name, email, or resume skill" value={q} onChange={(event) => setQ(event.target.value)} />
          <div className="mt-3 flex flex-wrap items-end gap-3">
            <label className="text-sm font-medium">Sort<select className={`${inputClass} mt-1`} value={sort} onChange={(event) => setSort(event.target.value as 'name' | 'newest' | 'oldest')}><option value="name">Name</option><option value="newest">Newest upload</option><option value="oldest">Oldest upload</option></select></label>
            <label className="text-sm font-medium">Uploaded after<input type="date" className={`${inputClass} mt-1`} value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} /></label>
            <label className="text-sm font-medium">Uploaded before<input type="date" className={`${inputClass} mt-1`} value={dateTo} onChange={(event) => setDateTo(event.target.value)} /></label>
            <label className="flex items-center gap-2 pb-2 text-sm font-medium"><input type="checkbox" checked={showExpired} onChange={(event) => setShowExpired(event.target.checked)} />Include expired</label>
          </div>
          {!candidates.length ? <div className="mt-3"><EmptyState title="No people match this search. Upload a resume to start." action="Choose resumes" /></div> : (
            <div className="mt-3 divide-y divide-[#E2E8F0]">
              {candidates.map((candidate) => <button type="button" key={candidate.id} onClick={() => setSelectedCandidate(candidate.id)} className="flex w-full items-center justify-between gap-3 py-3 text-left hover:bg-[#F8FAFC]">
                <span><span className="block font-medium">{candidate.displayName}{candidate.hasActiveDocuments === false && <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-[#B45309]">Expired</span>}</span><span className="text-xs text-[#475569]">{candidate.email ?? 'No email'} · {candidate.documentCount} resume(s){candidate.latestUploadAt ? ` · uploaded ${new Date(candidate.latestUploadAt).toLocaleDateString()}` : ''}</span></span>
                <span className="flex items-center gap-2">{candidate.hasInjectionMarkers && <HiringIcon name="injection" className="text-amber-700" />}{candidate.pendingDuplicate && <HiringIcon name="duplicate" className="text-amber-700" />}<HiringIcon name="open" /></span>
              </button>)}
            </div>
          )}
          {nextCursor && <div className="mt-3 text-center"><button type="button" className={buttonClass} disabled={loadingMore} onClick={() => void loadMore()}>{loadingMore ? 'Loading…' : 'Load more people'}</button></div>}
        </section>
      ) : (
        <section className={cardClass}>
          <h3 className="mb-3 font-semibold">Possible duplicates</h3>
          {!duplicates.length ? <EmptyState title="No possible duplicates need review." action="View all people" onAction={() => setTab('all')} /> : (
            <div className="space-y-3">{duplicates.map((duplicate) => {
              const docId = String(duplicate.documentId);
              return <article key={docId} className="grid gap-3 rounded-md border border-[#E2E8F0] p-3 md:grid-cols-2">
                <div><p className="text-xs uppercase text-[#475569]">New resume</p><p className="font-semibold">{String(duplicate.candidateName)}</p><p className={mutedClass}>{String(duplicate.candidateEmail ?? 'No email')}</p><p className="mt-2 text-xs text-[#475569]">{(duplicate.candidateFirstLines as string[] | undefined)?.join(' · ')}</p></div>
                <div><p className="text-xs uppercase text-[#475569]">Possible match</p><p className="font-semibold">{String(duplicate.possibleMatchName ?? 'Candidate unavailable')}</p><p className={mutedClass}>{String(duplicate.possibleMatchEmail ?? 'No email')}</p><p className="mt-2 text-xs text-[#475569]">{(duplicate.possibleMatchFirstLines as string[] | undefined)?.join(' · ')}</p></div>
                <div className="flex gap-2 md:col-span-2"><button className={primaryClass} type="button" onClick={() => void resolveDuplicate(docId, 'merge')}>Merge records</button><button className={buttonClass} type="button" onClick={() => void resolveDuplicate(docId, 'keep')}>Keep separate</button></div>
              </article>;
            })}</div>
          )}
        </section>
      )}
      {selectedCandidate && <CandidateDrawer candidateId={selectedCandidate} onClose={() => setSelectedCandidate('')} onChanged={() => { void Promise.all([refresh(), refreshDuplicates()]); }} />}
    </div>
  );
}

function CandidateDrawer({ candidateId, onClose, onChanged }: { candidateId: string; onClose: () => void; onChanged: () => void }) {
  const [candidate, setCandidate] = useState<Candidate | null>(null);
  const [location, setLocation] = useState('');
  const [workAuthorization, setWorkAuthorization] = useState('');
  const [availableFrom, setAvailableFrom] = useState('');
  const [reasonBySubmission, setReasonBySubmission] = useState<Record<string, string>>({});
  const [purgeText, setPurgeText] = useState('');
  const [error, setError] = useState('');
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const load = async () => {
    const result = await hiringRequest<{ candidate: Candidate }>(`/candidates/${candidateId}`);
    setCandidate(result.candidate);
    setLocation(result.candidate.facts.location ?? '');
    setWorkAuthorization(result.candidate.facts.workAuthorization ?? '');
    setAvailableFrom(result.candidate.facts.availableFrom ?? '');
  };
  useEffect(() => { void load().catch((cause: Error) => setError(cause.message)); }, [candidateId]);
  useEffect(() => {
    const dialog = dialogRef.current;
    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { closeRef.current(); return; }
      if (event.key !== 'Tab' || !dialog) return;
      const focusable = [...dialog.querySelectorAll<HTMLElement>('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex="0"]')];
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    dialog?.querySelector<HTMLElement>('button, input, select, textarea')?.focus();
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      previouslyFocused?.focus();
    };
  }, []);
  const saveFacts = async () => {
    try {
      await hiringRequest(`/candidates/${candidateId}`, json('PATCH', { facts: { location, workAuthorization, availableFrom: availableFrom || null } }));
      await load(); onChanged();
    } catch (cause) { setError((cause as Error).message); }
  };
  const changeStage = async (submission: Submission, stage: Submission['stage']) => {
    try { await hiringRequest(`/submissions/${submission.id}`, json('PATCH', { stage })); await load(); }
    catch (cause) { setError((cause as Error).message); }
  };
  const extendDocument = async (documentId: string) => {
    try { await hiringRequest(`/documents/${documentId}`, json('PATCH', { extendDays: 30 })); await load(); onChanged(); }
    catch (cause) { setError((cause as Error).message); }
  };
  const clearExpiry = async (documentId: string) => {
    try { await hiringRequest(`/documents/${documentId}`, json('PATCH', { expiresAt: null })); await load(); onChanged(); }
    catch (cause) { setError((cause as Error).message); }
  };
  const makeOwner = async (submission: Submission) => {
    try {
      await hiringRequest(`/submissions/${submission.id}/make-owner`, json('POST', { reason: reasonBySubmission[submission.id] }));
      await load();
    } catch (cause) { setError((cause as Error).message); }
  };
  const removeCandidate = async () => {
    try {
      await hiringRequest(`/candidates/${candidateId}`, json('DELETE', { confirm: purgeText }));
      onChanged(); onClose();
    } catch (cause) { setError((cause as Error).message); }
  };
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#0F172A]/35" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-label="Candidate details" tabIndex={-1} className="h-full w-full max-w-2xl overflow-y-auto bg-white p-5 shadow-xl">
        <div className="mb-4 flex items-start justify-between gap-3"><div><h2 className="text-lg font-semibold">{candidate?.displayName ?? 'Candidate'}</h2><p className="text-sm text-[#475569]">{candidate?.email ?? 'No email on file'}</p></div><button className={buttonClass} type="button" onClick={onClose}>Close</button></div>
        {error && <ErrorLine error={error} />}
        {!candidate ? <LoadingLine label="Loading candidate" /> : <div className="space-y-5">
          <section className={cardClass}><h3 className="mb-3 font-semibold">Candidate facts</h3>
            <div className="grid gap-3 md:grid-cols-3">
              <label className="text-sm font-medium">Location<input className={`${inputClass} mt-1`} value={location} onChange={(event) => setLocation(event.target.value)} /></label>
              <label className="text-sm font-medium">Work authorisation<input className={`${inputClass} mt-1`} value={workAuthorization} onChange={(event) => setWorkAuthorization(event.target.value)} /></label>
              <label className="text-sm font-medium">Available from<input type="date" className={`${inputClass} mt-1`} value={availableFrom} onChange={(event) => setAvailableFrom(event.target.value)} /></label>
            </div>
            <button type="button" className={`${buttonClass} mt-3`} onClick={() => void saveFacts()}>Save facts</button>
          </section>
          <section className={cardClass}><h3 className="mb-3 font-semibold">Resume documents</h3>
            {candidate.documents?.map((doc) => <article key={doc.id} className="mb-4 border-b border-[#E2E8F0] pb-4 last:border-0">
              <p className="mb-2 text-sm font-medium">{doc.fileName} · {doc.fileType}{doc.expiresAt ? <span className={`ml-2 rounded px-1.5 py-0.5 text-xs ${(expiryDate(doc.expiresAt) ?? new Date(0)) < new Date() ? 'bg-amber-100 text-[#B45309]' : 'bg-slate-100 text-[#475569]'}`}>{(expiryDate(doc.expiresAt) ?? new Date(0)) < new Date() ? 'Expired' : 'Expires'} {(expiryDate(doc.expiresAt) ?? new Date(0)).toLocaleDateString()}</span> : null}</p>
              <div className="mb-2 flex gap-2">
                <button type="button" className={buttonClass} onClick={() => void extendDocument(doc.id)}>Extend +30 days</button>
                {doc.expiresAt && <button type="button" className={buttonClass} onClick={() => void clearExpiry(doc.id)}>Never expire</button>}
              </div>
              {doc.injectionMarkers.length > 0 && <p className="mb-2 flex items-center gap-1 text-sm text-amber-700"><HiringIcon name="injection" />Instruction-like text flagged for review.</p>}
              <pre className="max-h-64 overflow-auto rounded-md bg-[#F8FAFC] p-3 text-xs leading-5">{doc.text.split('\n').map((line, index) => `${index + 1}: ${line}`).join('\n')}</pre>
            </article>)}
          </section>
          <section className={cardClass}><h3 className="mb-3 font-semibold">Submissions</h3>
            {!candidate.submissions?.length ? <p className={mutedClass}>No submissions yet.</p> : candidate.submissions.map((submission) => <article key={submission.id} className="mb-3 rounded-md border border-[#E2E8F0] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium">{submission.requisitionTitle}</span>{Boolean(submission.isOwner) && <span className="flex items-center gap-1 text-xs text-[#047857]"><HiringIcon name="owner" size={13} />Owning vendor</span>}</div>
              <p className="mt-1 text-sm text-[#475569]">{submission.vendorName ?? 'Direct'} · {submission.stage}</p>
              <label className="mt-2 block text-sm font-medium">Stage<select className={`${inputClass} mt-1`} value={submission.stage} onChange={(event) => void changeStage(submission, event.target.value as Submission['stage'])}>{stageOptions.map((stage) => <option key={stage}>{stage}</option>)}</select></label>
              {!submission.isOwner && <div className="mt-2 flex gap-2"><label className="flex-1 text-sm font-medium">Reason to make owner<input className={`${inputClass} mt-1`} value={reasonBySubmission[submission.id] ?? ''} onChange={(event) => setReasonBySubmission((items) => ({ ...items, [submission.id]: event.target.value }))} required /></label><button type="button" className={`${buttonClass} mt-6`} disabled={!reasonBySubmission[submission.id]?.trim()} onClick={() => void makeOwner(submission)}>Make owner</button></div>}
            </article>)}
          </section>
          <BestJds candidateId={candidateId} />
          <section className={`${cardClass} border-red-200`}><h3 className="font-semibold text-[#B91C1C]">Delete candidate</h3><p className="mt-1 text-sm text-[#475569]">This permanently removes this candidate’s documents, submissions, and matches.</p><label className="mt-3 block text-sm font-medium">Type PURGE to confirm<input className={`${inputClass} mt-1`} value={purgeText} onChange={(event) => setPurgeText(event.target.value)} /></label><button type="button" className="mt-2 rounded-md bg-[#B91C1C] px-3 py-2 text-sm font-medium text-white disabled:opacity-50" disabled={purgeText !== 'PURGE'} onClick={() => void removeCandidate()}>Delete candidate</button></section>
        </div>}
      </div>
    </div>
  );
}

function BestJds({ candidateId }: { candidateId: string }) {
  const [items, setItems] = useState<Array<{ requisitionId: string; title: string; projectName: string; clientName: string; score: number; gateStatus: string; notFound: string[] }>>([]);
  const [error, setError] = useState('');
  useEffect(() => {
    void hiringRequest<{ items: typeof items }>(`/candidates/${candidateId}/best-jds`).then((result) => setItems(result.items)).catch((cause: Error) => setError(cause.message));
  }, [candidateId]);
  return <section className={cardClass}><h3 className="mb-3 font-semibold">Best JDs for this person</h3>{error && <ErrorLine error={error} />}{!items.length ? <p className={mutedClass}>No open or draft JDs with reviewed requirements.</p> : items.map((item) => <div key={item.requisitionId} className="border-b border-[#E2E8F0] py-2 last:border-0"><p className="font-medium">{item.title}</p><p className="text-sm text-[#475569]">{item.clientName} / {item.projectName} · {item.score}% of weighted requirements found</p><p className="text-xs text-[#475569]">Not found: {item.notFound.join(', ') || 'none'}</p></div>)}</section>;
}

function MatchesPage({ hideNames, setHideNames, initialRequisitionId, onNavigate }: PageProps) {
  const [requisitions, setRequisitions] = useState<Requisition[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [jdQuery, setJdQuery] = useState('');
  const [requisitionId, setRequisitionId] = useState(initialRequisitionId ?? '');
  const [gate, setGate] = useState('all');
  const [minScore, setMinScore] = useState('');
  const [submittedOnly, setSubmittedOnly] = useState(false);
  const [vendorId, setVendorId] = useState('');
  const [stage, setStage] = useState('');
  const [items, setItems] = useState<HiringMatch[]>([]);
  const [fresh, setFresh] = useState<boolean | null>(null);
  const [total, setTotal] = useState(0);
  const [cursor, setCursor] = useState<string | null>(null);
  const [expanded, setExpanded] = useState('');
  const [explanations, setExplanations] = useState<Record<string, MatchExplanation | 'loading' | 'error'>>({});
  const [localInference, setLocalInference] = useState<boolean | null>(null);
  const [submitVendor, setSubmitVendor] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    void Promise.all([
      hiringRequest<{ items: Requisition[] }>('/requisitions'),
      hiringRequest<HiringList<Vendor>>('/vendors?limit=100'),
    ]).then(([jdResult, vendorResult]) => {
      if (active) {
        setRequisitions(jdResult.items); setVendors(vendorResult.items);
        if (!requisitionId && jdResult.items[0]) setRequisitionId(jdResult.items[0].id);
      }
    }).catch((cause: Error) => { if (active) setError(cause.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  const filteredJds = useMemo(() => requisitions.filter((item) => item.title.toLowerCase().includes(jdQuery.toLowerCase())), [requisitions, jdQuery]);
  const queryUrl = (nextCursor?: string | null) => {
    const query = new URLSearchParams({ limit: '50', gate });
    if (minScore) query.set('minScore', minScore);
    if (submittedOnly) query.set('submittedOnly', '1');
    if (vendorId) query.set('vendorId', vendorId);
    if (stage) query.set('stage', stage);
    if (hideNames) query.set('hideNames', '1');
    if (nextCursor) query.set('cursor', nextCursor);
    return `/requisitions/${requisitionId}/matches?${query}`;
  };
  const loadMatches = async (append = false) => {
    if (!requisitionId) {
      setItems([]); setFresh(null); setTotal(0); setCursor(null);
      return;
    }
    setBusy(true); setError('');
    try {
      const result = await hiringRequest<{ items: HiringMatch[]; fresh: boolean; total: number; nextCursor: string | null }>(queryUrl(append ? cursor : null));
      setItems((current) => append ? [...current, ...result.items] : result.items);
      setFresh(result.fresh); setTotal(result.total); setCursor(result.nextCursor);
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  };
  useEffect(() => { setCursor(null); setExpanded(''); void loadMatches(false); }, [requisitionId, gate, minScore, submittedOnly, vendorId, stage, hideNames]);
  const runMatching = async () => {
    if (!requisitionId) return;
    setBusy(true); setError('');
    try {
      await hiringRequest(`/requisitions/${requisitionId}/match`, json('POST'));
      await loadMatches(false);
    } catch (cause) { setError((cause as Error).message); }
    finally { setBusy(false); }
  };
  const explanationKey = (match: HiringMatch) => {
    // the cache key must die with the inputs it was written from: after a
    // rescoring changes score/evidence, a stale narrative beside new numbers
    // is worse than no narrative
    const fingerprint = `${match.score}|${match.items.map((item) => `${item.skill}:${item.evidence.length}`).join(',')}|${match.notFound.join(',')}`;
    return `${requisitionId}:${match.candidateId}:${hideNames ? 'hidden' : 'named'}:${fingerprint}`;
  };
  const loadExplanation = async (match: HiringMatch) => {
    const key = explanationKey(match);
    setExplanations((current) => ({ ...current, [key]: 'loading' }));
    try {
      const result = await hiringRequest<{ explanation: MatchExplanation }>(`/requisitions/${encodeURIComponent(requisitionId)}/explain/${encodeURIComponent(match.candidateId)}${hideNames ? '?hideNames=1' : ''}`, hiringJson('POST'));
      setExplanations((current) => ({ ...current, [key]: result.explanation }));
    } catch {
      setExplanations((current) => ({ ...current, [key]: 'error' }));
    }
  };

  const toggleExpanded = (match: HiringMatch) => {
    const opening = expanded !== match.candidateId;
    setExpanded(opening ? match.candidateId : '');
    // expanding auto-loads the explanation — but only when inference is
    // local. candidate evidence is other people's resumes: sending it to a
    // cloud provider must stay a deliberate click, not a side effect of
    // opening a row
    if (!opening || explanations[explanationKey(match)]) return;
    // probe at expand time, not just on mount: switching the provider in
    // Settings must immediately change the consent boundary — a stale cached
    // 'local' would keep auto-sending evidence after the user moved to cloud
    void fetch('/api/ai/provider-status')
      .then((res) => res.json())
      .then((body) => {
        const local = body?.providerId === 'local_model_server';
        setLocalInference(local);
        if (local) void loadExplanation(match);
      })
      .catch(() => setLocalInference(false));
  };

  const updateStage = async (match: HiringMatch, nextStage: Submission['stage']) => {
    if (!match.submission) return;
    try {
      await hiringRequest(`/submissions/${match.submission.id}`, json('PATCH', { stage: nextStage }));
      await hiringRequest(`/requisitions/${requisitionId}/match`, json('POST'));
      await loadMatches(false);
    } catch (cause) { setError((cause as Error).message); }
  };
  const submitToJd = async (candidateId: string) => {
    try {
      await hiringRequest('/submissions', json('POST', {
        candidateId, requisitionId, ...(submitVendor[candidateId] ? { vendorId: submitVendor[candidateId] } : {}),
      }));
      await hiringRequest(`/requisitions/${requisitionId}/match`, json('POST'));
      await loadMatches(false);
    } catch (cause) { setError((cause as Error).message); }
  };
  if (loading) return <LoadingLine label="Loading matches" />;
  return (
    <div className="space-y-4">
      <PageTitle title="Matches" description="Rule-based scores show which requirements were found in resume text; they are not a hiring decision." />
      {error && <ErrorLine error={error} />}
      <section className={cardClass}>
        <div className="grid gap-3 md:grid-cols-[1.2fr_1fr]">
          <label className="text-sm font-medium">Search JDs<input className={`${inputClass} mt-1`} value={jdQuery} onChange={(event) => setJdQuery(event.target.value)} placeholder="Search by JD title" /></label>
          <label className="text-sm font-medium">Select JD<select className={`${inputClass} mt-1`} value={requisitionId} onChange={(event) => setRequisitionId(event.target.value)}><option value="">Choose a JD</option>{filteredJds.map((item) => <option key={item.id} value={item.id}>{item.title} · {item.projectName}</option>)}</select></label>
        </div>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="text-sm font-medium">Gate<select className={`${inputClass} mt-1`} value={gate} onChange={(event) => setGate(event.target.value)}><option value="all">All gates</option><option value="pass">Pass</option><option value="unknown">Unknown</option><option value="fail">Fail</option></select></label>
          <label className="text-sm font-medium">Minimum score<input type="number" min="0" max="100" className={`${inputClass} mt-1 w-28`} value={minScore} onChange={(event) => setMinScore(event.target.value)} /></label>
          <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" checked={submittedOnly} onChange={(event) => setSubmittedOnly(event.target.checked)} />Submitted only</label>
          <label className="text-sm font-medium">Vendor<select className={`${inputClass} mt-1`} value={vendorId} onChange={(event) => setVendorId(event.target.value)}><option value="">All vendors</option>{vendors.map((vendor) => <option key={vendor.id} value={vendor.id}>{vendor.name}</option>)}</select></label>
          <label className="text-sm font-medium">Stage<select className={`${inputClass} mt-1`} value={stage} onChange={(event) => setStage(event.target.value)}><option value="">All stages</option>{stageOptions.map((value) => <option key={value}>{value}</option>)}</select></label>
          <button type="button" className={primaryClass} disabled={!requisitionId || busy} onClick={() => void runMatching()}><HiringIcon name="rescore" />Run matching</button>
          <button type="button" aria-pressed={hideNames} className={buttonClass} onClick={() => setHideNames(!hideNames)}><HiringIcon name={hideNames ? 'showNames' : 'hideNames'} />{hideNames ? 'Show names' : 'Hide names'}</button>
          <button type="button" className={buttonClass} disabled={!requisitionId} onClick={() => void downloadHiringCsv(`/requisitions/${requisitionId}/shortlist.csv?hideNames=${hideNames ? '1' : '0'}`, 'hiring-shortlist.csv').catch((cause) => setError(cause.message))}><HiringIcon name="export" />Export shortlist CSV</button>
          <button type="button" className={buttonClass} disabled={!requisitionId} onClick={() => onNavigate('cockpit', requisitionId)} data-testid="open-cockpit"><HiringIcon name="matches" />KPI cockpit</button>
        </div>
        {fresh === false && <p className="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">Results are out of date — re-run matching.</p>}
        {fresh === true && <p className="mt-3 text-sm text-[#047857]">Results are current for the candidate documents and JD revision.</p>}
      </section>
      {busy && <LoadingLine label="Matching or loading results" />}
      {!busy && requisitionId && !items.length && <EmptyState title="No match rows for these filters." action="Run matching" onAction={() => void runMatching()} />}
      {!!items.length && <section className={`${cardClass} overflow-x-auto`}>
        <p className="mb-3 text-sm text-[#475569]">{total} people in this result set. Scores describe found requirements, not overall suitability.</p>
        <table className="w-full min-w-[830px] text-left text-sm">
          <thead className="border-b border-[#E2E8F0] text-xs uppercase text-[#475569]"><tr><th className="p-2">#</th><th className="p-2">Person</th><th className="p-2">Score</th><th className="p-2">Gates</th><th className="p-2">Requirements</th><th className="p-2">Vendor / stage</th><th /></tr></thead>
          <tbody>{items.map((match, index) => <Fragment key={match.candidateId}>
            <tr className="border-b border-[#E2E8F0] align-top last:border-0">
              <td className="p-2">{index + 1}</td>
              <td className="p-2"><button type="button" className="font-medium text-[#0052CC] underline" onClick={() => toggleExpanded(match)}>{hideNames ? candidateLabel(match.candidateId) : match.displayName}</button>{match.stale && <p className="text-xs text-amber-700">Stale</p>}</td>
              <td className="p-2"><span className="block tabular-nums">{match.score}%</span><span className="mt-1 block h-2 w-24 rounded bg-[#E2E8F0]"><span className="block h-2 rounded bg-[#0052CC]" style={{ width: `${match.score}%` }} /></span></td>
              <td className="p-2"><span title={match.gateStatus} className={`inline-flex items-center gap-1 ${match.gateStatus === 'pass' ? 'text-[#047857]' : match.gateStatus === 'fail' ? 'text-[#B91C1C]' : 'text-[#B45309]'}`}><HiringIcon name={match.gateStatus} />{match.gateStatus}</span>{(() => {
                // gate noise: passing gates are the common case — collapse them
                // into a count so attention lands on the ones needing review
                const attention = match.gates.filter((item) => item.status !== 'pass');
                const passing = match.gates.length - attention.length;
                return <>
                  {attention.map((item) => <span key={item.gate} title={`${item.gate}: ${item.detail}`} className="ml-1 inline-flex"><HiringIcon name={item.status} size={13} /></span>)}
                  {passing > 0 && <span title={`${passing} gate${passing === 1 ? '' : 's'} passing`} className="ml-1 rounded bg-emerald-50 px-1 text-xs text-[#047857]">+{passing}</span>}
                </>;
              })()}</td>
              <td className="p-2"><div className="flex max-w-56 flex-wrap gap-1">{match.items.filter((item) => item.found).map((item) => <span key={item.skill} className="rounded bg-emerald-50 px-2 py-1 text-xs text-[#047857]">{item.skill}</span>)}{match.notFound.map((skill) => <span key={skill} className="rounded bg-[#F1F5F9] px-2 py-1 text-xs text-[#475569]">{skill} not found</span>)}</div></td>
              <td className="p-2">{match.submission ? <><span className="block">{match.submission.vendorName ?? 'Direct'} {match.submission.isOwner && <HiringIcon name="owner" size={13} />}</span><select aria-label="Submission stage" className={`${inputClass} mt-1`} value={match.submission.stage} onChange={(event) => void updateStage(match, event.target.value as Submission['stage'])}>{stageOptions.map((value) => <option key={value}>{value}</option>)}</select></> : <div className="flex flex-col gap-1"><label className="sr-only" htmlFor={`submit-vendor-${match.candidateId}`}>Vendor for submission</label><select id={`submit-vendor-${match.candidateId}`} className={inputClass} value={submitVendor[match.candidateId] ?? ''} onChange={(event) => setSubmitVendor((items) => ({ ...items, [match.candidateId]: event.target.value }))}><option value="">Direct</option>{vendors.map((vendor) => <option key={vendor.id} value={vendor.id}>{vendor.name}</option>)}</select><button className={buttonClass} type="button" onClick={() => void submitToJd(match.candidateId)}>Submit to this JD</button></div>}</td>
              <td className="p-2"><button type="button" aria-label={`Open evidence for ${hideNames ? 'candidate' : match.displayName}`} className={buttonClass} aria-expanded={expanded === match.candidateId} onClick={() => toggleExpanded(match)}><HiringIcon name="open" /><span className="ml-1 text-xs">Evidence</span></button></td>
            </tr>
            {expanded === match.candidateId && <tr className="border-b border-[#E2E8F0]"><td colSpan={7} className="bg-[#F8FAFC] p-3">
              <div className="mb-3 rounded border border-[#E2E8F0] bg-white p-3">
                <div className="mb-1 flex items-center gap-2">
                  <p className="text-xs font-semibold text-[#475569]">Why this score</p>
                  {explanations[explanationKey(match)] && explanations[explanationKey(match)] !== 'loading' && explanations[explanationKey(match)] !== 'error' && (
                    <span className={`rounded px-2 py-0.5 text-xs ${(explanations[explanationKey(match)] as MatchExplanation).source === 'llm' ? 'bg-emerald-50 text-[#047857]' : 'bg-[#F1F5F9] text-[#475569]'}`}>
                      {(explanations[explanationKey(match)] as MatchExplanation).source === 'llm' ? 'AI-written, evidence-checked' : 'Rule-based'}
                    </span>
                  )}
                </div>
                
                {!explanations[explanationKey(match)] && localInference !== true && (
                  <div>
                    <button type="button" className={buttonClass} onClick={() => void loadExplanation(match)}>Explain in plain language</button>
                    {localInference === false && <p className="mt-1 text-xs text-[#B45309]">Writes with the configured AI provider — if that is a cloud service, candidate evidence leaves this machine when you click.</p>}
                  </div>
                )}
                {explanations[explanationKey(match)] === 'loading' && <p className="flex items-center gap-2 text-sm text-[#475569]"><HiringIcon name="busy" />Writing explanation…</p>}
                {explanations[explanationKey(match)] === 'error' && <p className="text-sm text-[#B91C1C]">Could not write an explanation — the evidence below still shows exactly what was found. <button type="button" className="underline" onClick={() => void loadExplanation(match)}>Retry</button></p>}
                {explanations[explanationKey(match)] && explanations[explanationKey(match)] !== 'loading' && explanations[explanationKey(match)] !== 'error' && (() => { const ex = explanations[explanationKey(match)] as MatchExplanation; return <>
                  <p className="text-sm">{ex.summary}</p>
                  {ex.llmError && <p className="mt-1 text-xs text-[#B45309]">AI explanation unavailable, showing exact matcher facts instead.</p>}
                  {ex.gaps.length > 0 && <p className="mt-1 text-sm text-[#475569]">Gaps: {ex.gaps.join(', ')}</p>}
                </>; })()}
              </div>
              {match.items.filter((item) => item.evidence.length).map((item) => <div key={item.skill} className="mb-2"><p className="text-xs font-semibold text-[#475569]">{item.skill}</p>{item.evidence.map((evidence) => <p key={`${item.skill}-${evidence.line}`} className="flex gap-2 text-sm"><HiringIcon name="evidence" /><span>Line {evidence.line}: “{evidence.quote}”</span></p>)}</div>)}
              {match.notFound.length > 0 && <p className="text-sm text-[#475569]">Not found in this resume: {match.notFound.join(', ')}</p>}
            </td></tr>}
          </Fragment>)}</tbody>
        </table>
        {cursor && <button type="button" className={`${buttonClass} mt-4`} disabled={busy} onClick={() => void loadMatches(true)}>Load more</button>}
      </section>}
    </div>
  );
}

function VendorsPage() {
  const [items, setItems] = useState<Vendor[]>([]);
  const [q, setQ] = useState('');
  const [name, setName] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [editing, setEditing] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const refresh = async () => {
    const result = await hiringRequest<HiringList<Vendor>>(`/vendors?q=${encodeURIComponent(q)}&includeArchived=${showArchived ? '1' : '0'}&limit=100`);
    setItems(result.items);
  };
  useEffect(() => {
    let active = true;
    void hiringRequest<HiringList<Vendor>>('/vendors?limit=100').then((result) => { if (active) setItems(result.items); })
      .catch((cause: Error) => { if (active) setError(cause.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  useEffect(() => { void refresh().catch((cause: Error) => setError(cause.message)); }, [q, showArchived]);
  const save = async (event: FormEvent) => {
    event.preventDefault(); setError('');
    try {
      await hiringRequest(`/vendors${editing ? `/${editing}` : ''}`, json(editing ? 'PATCH' : 'POST', { name, contactName: contactName || undefined, contactEmail: contactEmail || undefined }));
      setName(''); setContactName(''); setContactEmail(''); setEditing('');
      await refresh();
    } catch (cause) { setError((cause as Error).message); }
  };
  const edit = (vendor: Vendor) => {
    setEditing(vendor.id); setName(vendor.name); setContactName(vendor.contactName ?? ''); setContactEmail(vendor.contactEmail ?? '');
  };
  const archive = async (vendor: Vendor, archived: boolean) => {
    try { await hiringRequest(`/vendors/${vendor.id}`, json('PATCH', { archived })); await refresh(); }
    catch (cause) { setError((cause as Error).message); }
  };
  if (loading) return <LoadingLine label="Loading vendors" />;
  return <div className="space-y-4"><PageTitle title="Vendors" description="Track submissions and the vendor that currently owns each submission." />{error && <ErrorLine error={error} />}
    <form className={`${cardClass} grid gap-3 md:grid-cols-[1fr_1fr_1fr_auto]`} onSubmit={save}>
      <label className="text-sm font-medium">Vendor name<input className={`${inputClass} mt-1`} value={name} onChange={(event) => setName(event.target.value)} required /></label>
      <label className="text-sm font-medium">Contact name<input className={`${inputClass} mt-1`} value={contactName} onChange={(event) => setContactName(event.target.value)} /></label>
      <label className="text-sm font-medium">Contact email<input type="email" className={`${inputClass} mt-1`} value={contactEmail} onChange={(event) => setContactEmail(event.target.value)} /></label>
      <button type="submit" className={`${primaryClass} self-end`}>{editing ? 'Save vendor' : 'Add vendor'}</button>
    </form>
    <section className={`${cardClass} overflow-x-auto`}>
      <div className="mb-3 flex flex-wrap items-end gap-4"><label className="block text-sm font-medium">Search vendors<input className={`${inputClass} mt-1 max-w-md`} value={q} onChange={(event) => setQ(event.target.value)} placeholder="Vendor name" /></label><label className="flex items-center gap-2 pb-2 text-sm font-medium"><input type="checkbox" checked={showArchived} onChange={(event) => setShowArchived(event.target.checked)} />Show archived</label></div>
      {!items.length ? <EmptyState title="No vendors match this search." action="Add a vendor" /> : <table className="w-full min-w-[620px] text-left text-sm"><thead className="border-b border-[#E2E8F0] text-xs uppercase text-[#475569]"><tr><th className="p-2">Vendor</th><th className="p-2">Contact</th><th className="p-2">Submissions</th><th className="p-2">Owned</th><th /></tr></thead><tbody>{items.map((vendor) => <tr key={vendor.id} className="border-b border-[#E2E8F0] last:border-0"><td className="p-2 font-medium">{vendor.name}{vendor.archivedAt && <span className="ml-2 rounded bg-amber-100 px-1.5 py-0.5 text-xs text-[#B45309]">Archived</span>}</td><td className="p-2">{vendor.contactName ?? '—'}{vendor.contactEmail && <span className="block text-xs text-[#475569]">{vendor.contactEmail}</span>}</td><td className="p-2">{vendor.submissionCount}</td><td className="p-2">{vendor.ownerCount}</td><td className="p-2"><button type="button" className={buttonClass} onClick={() => edit(vendor)}>Edit</button><button type="button" className={`${buttonClass} ml-2`} onClick={() => void archive(vendor, !vendor.archivedAt)}><HiringIcon name="archive" />{vendor.archivedAt ? 'Unarchive' : 'Archive'}</button></td></tr>)}</tbody></table>}
    </section>
  </div>;
}

function AuditPage() {
  const [items, setItems] = useState<HiringAudit[]>([]);
  const [entityType, setEntityType] = useState('');
  const [cursor, setCursor] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const load = async (next?: string | null, append = false) => {
    const query = new URLSearchParams({ limit: '50', ...(entityType ? { entityType } : {}), ...(next ? { cursor: next } : {}) });
    const result = await hiringRequest<{ items: HiringAudit[]; nextCursor: string | null }>(`/audit?${query}`);
    setItems((old) => append ? [...old, ...result.items] : result.items);
    setCursor(result.nextCursor);
  };
  useEffect(() => {
    let active = true;
    setLoading(true);
    const query = new URLSearchParams({ limit: '50' });
    void hiringRequest<{ items: HiringAudit[]; nextCursor: string | null }>(`/audit?${query}`).then((result) => {
      if (active) { setItems(result.items); setCursor(result.nextCursor); }
    }).catch((cause: Error) => { if (active) setError(cause.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  useEffect(() => { setLoading(true); void load(null).catch((cause: Error) => setError(cause.message)).finally(() => setLoading(false)); }, [entityType]);
  return <div className="space-y-4"><PageTitle title="Audit log" description="Append-only events record entity ids and field names, not candidate personal data." />{error && <ErrorLine error={error} />}
    <section className={`${cardClass} overflow-x-auto`}>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-3"><label className="text-sm font-medium">Entity type<select className={`${inputClass} mt-1`} value={entityType} onChange={(event) => setEntityType(event.target.value)}><option value="">All entity types</option>{['client', 'project', 'team', 'vendor', 'requisition', 'candidate', 'document', 'submission'].map((value) => <option key={value}>{value}</option>)}</select></label><button type="button" className={buttonClass} onClick={() => void downloadHiringCsv(`/audit.csv${entityType ? `?entityType=${encodeURIComponent(entityType)}` : ''}`, 'hiring-audit.csv').catch((cause) => setError(cause.message))}><HiringIcon name="export" />Export CSV</button></div>
      {loading ? <LoadingLine label="Loading audit log" /> : !items.length ? <EmptyState title="No audit events for this filter." action="Show all events" onAction={() => setEntityType('')} /> : <table className="w-full min-w-[680px] text-left text-sm"><thead className="border-b border-[#E2E8F0] text-xs uppercase text-[#475569]"><tr><th className="p-2">Time</th><th className="p-2">Action</th><th className="p-2">Entity</th><th className="p-2">ID</th><th className="p-2">Detail</th></tr></thead><tbody>{items.map((item) => <tr key={item.seq} className="border-b border-[#E2E8F0] align-top last:border-0"><td className="p-2 whitespace-nowrap">{new Date(item.at).toLocaleString()}</td><td className="p-2">{item.action}</td><td className="p-2">{item.entityType}</td><td className="p-2 font-mono text-xs">{item.entityId}</td><td className="p-2"><code className="text-xs">{JSON.stringify(item.detail)}</code></td></tr>)}</tbody></table>}
      {cursor && <button type="button" className={`${buttonClass} mt-3`} disabled={loading} onClick={() => void load(cursor, true)}>Load more</button>}
    </section>
  </div>;
}

function SettingsPage({ hideNames, setHideNames, status }: PageProps) {
  const [purgeText, setPurgeText] = useState('');
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const purge = async () => {
    try {
      await hiringRequest('/purge-all', json('POST', { confirm: purgeText }));
      setDone(true); setPurgeText('');
    } catch (cause) { setError((cause as Error).message); }
  };
  return <div className="max-w-3xl space-y-4"><PageTitle title="Hiring settings" description="Preferences and local database details." />{error && <ErrorLine error={error} />}
    <section className={cardClass}><h3 className="font-semibold">Privacy defaults</h3><button type="button" aria-pressed={hideNames} className={`${buttonClass} mt-3`} onClick={() => setHideNames(!hideNames)}><HiringIcon name={hideNames ? 'showNames' : 'hideNames'} />{hideNames ? 'Names hidden in Matches' : 'Names visible in Matches'}</button></section>
    <section className={cardClass}><h3 className="font-semibold">Hiring database</h3><p className="mt-2 text-sm text-[#475569]">SQLite file: <code className="break-all">{status.dbPath ?? 'Unavailable'}</code></p><p className="mt-1 text-sm text-[#475569]">Hiring data is separate from My job search and stays on this machine.</p></section>
    <section className={cardClass}><h3 className="font-semibold">Version 1 limits</h3><ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-[#475569]"><li>No LLM or semantic re-ranking.</li><li>No multi-user accounts, roles, email inbox, or vendor portal intake.</li><li>No ZIP intake.</li><li>No bias or adverse-impact reports; demographic data is not collected.</li><li>Location, work authorisation, availability, and rate are entered by the user, not parsed from resume text.</li></ul></section>
    <section className={`${cardClass} border-red-200`}><h3 className="font-semibold text-[#B91C1C]">Delete all Hiring data</h3><p className="mt-1 text-sm text-[#475569]">This permanently deletes candidates, documents, submissions, JDs, projects, clients, vendors, and audit history.</p><label className="mt-3 block text-sm font-medium">Type PURGE to confirm<input className={`${inputClass} mt-1`} value={purgeText} onChange={(event) => setPurgeText(event.target.value)} /></label><button className="mt-2 rounded-md bg-[#B91C1C] px-3 py-2 text-sm font-medium text-white disabled:opacity-50" type="button" disabled={purgeText !== 'PURGE'} onClick={() => void purge()}>Delete all Hiring data</button>{done && <p role="status" className="mt-2 text-sm text-[#047857]">Hiring data was deleted.</p>}</section>
  </div>;
}

export default function HiringPages(props: PageProps) {
  switch (props.page) {
    case 'home': return <OverviewPage {...props} />;
    case 'projects': return <ProjectsPage {...props} />;
    case 'jds': return <JdsPage {...props} />;
    case 'people': return <PeoplePage initialTab={props.initialTab} />;
    case 'matches': return <MatchesPage {...props} />;
    case 'cockpit': return <CockpitPage initialRequisitionId={props.initialRequisitionId} onNavigate={props.onNavigate} />;
    case 'vendors': return <VendorsPage />;
    case 'audit': return <AuditPage />;
    case 'settings': return <SettingsPage {...props} />;
    default: return null;
  }
}
