/**
 * Manage Subagents — Avira-styled studio for the declarative Agentforce
 * registry. Inspect classification scope, plain-English guardrails and
 * assigned actions; toggle subagents ON/OFF; edit guardrails live; create
 * new subagents (written to subagents/<slug>.md with server hot-reload).
 */
import { useEffect, useState } from 'react';
import { X, Bot, Plus, Loader2, ShieldCheck, Zap, FileText } from 'lucide-react';

export interface SubagentDef {
  slug: string;
  name: string;
  title: string;
  description: string;
  allowedActions: string[];
  enabled: boolean;
  guardrails: string;
  category: string | null;
}

export function SubagentManagerModal({ open, onClose, notify }: {
  open: boolean;
  onClose: () => void;
  notify?: (msg: string) => void;
}) {
  const [agents, setAgents] = useState<SubagentDef[]>([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [saving, setSaving] = useState(false);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [newActions, setNewActions] = useState('');
  const [newGuardrails, setNewGuardrails] = useState('');

  const refresh = () => {
    setLoading(true);
    fetch('/api/subagents')
      .then((r) => r.json())
      .then((d) => {
        if (d?.ok && Array.isArray(d.subagents)) {
          setAgents(d.subagents);
          if (!selected && d.subagents.length > 0) setSelected(d.subagents[0].slug);
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => { if (open) refresh(); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const a = agents.find((x) => x.slug === selected);
    if (a) setEditText(a.guardrails);
  }, [selected, agents]);

  if (!open) return null;
  const current = agents.find((x) => x.slug === selected) ?? null;

  const save = async () => {
    if (!current) return;
    setSaving(true);
    try {
      const res = await fetch('/api/subagents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: current.slug,
          name: current.name,
          title: current.title,
          description: current.description,
          allowedActions: current.allowedActions,
          enabled: current.enabled,
          guardrails: editText,
        }),
      });
      const d = await res.json();
      if (d?.ok) { notify?.(`Subagent "${current.title}" updated — hot-reloaded, no restart needed`); refresh(); }
      else notify?.(`Save failed: ${d?.error ?? res.status}`);
    } finally { setSaving(false); }
  };

  const toggle = async (agent: SubagentDef) => {
    await fetch('/api/subagents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...agent, guardrails: agent.guardrails, enabled: !agent.enabled }),
    });
    refresh();
  };

  const create = async () => {
    const name = newName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (!name) return;
    setSaving(true);
    try {
      const res = await fetch('/api/subagents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          slug: name,
          name,
          title: newName.trim(),
          description: `Custom subagent — ${newName.trim()}`,
          allowedActions: newActions.split(',').map((a) => a.trim()).filter(Boolean),
          enabled: true,
          guardrails: newGuardrails || `# Instructions & Guardrails\n\nYou are the ${newName.trim()} subagent.\n\nGuardrails:\n- Never invent facts.\n- Stay inside your assigned actions.`,
        }),
      });
      const d = await res.json();
      if (d?.ok) {
        notify?.(`Subagent "${newName.trim()}" created — live immediately via hot reload`);
        setCreating(false); setNewName(''); setNewActions(''); setNewGuardrails('');
        refresh();
      } else notify?.(`Create failed: ${d?.error ?? res.status}`);
    } finally { setSaving(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#0F172A]/30 backdrop-blur-[2px]" data-testid="subagent-manager-modal" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl w-[720px] max-w-[94vw] max-h-[86vh] flex flex-col overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2 px-5 py-3.5 border-b border-[#E2E8F0] shrink-0">
          <span className="w-7 h-7 rounded-lg bg-[#0052CC] text-white flex items-center justify-center"><Bot size={14} /></span>
          <div className="flex-1 min-w-0">
            <div className="text-[14px] font-semibold text-[#0F172A]">Manage Subagents</div>
            <div className="text-[10.5px] text-[#64748B]">Declarative Agentforce registry — plain-English guardrails, hot-reloaded from subagents/*.md</div>
          </div>
          <button onClick={() => setCreating((c) => !c)} data-testid="create-subagent-toggle" className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#0052CC] text-white text-[11px] font-medium hover:bg-[#0043A6] transition-colors">
            <Plus size={12} /> Create New Subagent
          </button>
          <button onClick={onClose} className="p-1.5 rounded-lg text-[#64748B] hover:bg-[#F1F5F9] transition-colors"><X size={15} /></button>
        </div>

        {creating && (
          <div className="px-5 py-3 bg-[#F8FAFC] border-b border-[#E2E8F0] shrink-0 space-y-2" data-testid="create-subagent-form">
            <input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Subagent name (e.g. ATS Optimizer)" className="w-full px-3 py-1.5 rounded-lg border border-[#E2E8F0] text-[12px] outline-none focus:border-[#0052CC]" />
            <input value={newActions} onChange={(e) => setNewActions(e.target.value)} placeholder="Allowed actions, comma-separated (e.g. update_summary, reorder_highlights)" className="w-full px-3 py-1.5 rounded-lg border border-[#E2E8F0] text-[12px] outline-none focus:border-[#0052CC]" />
            <textarea value={newGuardrails} onChange={(e) => setNewGuardrails(e.target.value)} placeholder="Plain-English guardrails (optional — a safe template is generated)" rows={3} className="w-full px-3 py-1.5 rounded-lg border border-[#E2E8F0] text-[12px] outline-none focus:border-[#0052CC] resize-none" />
            <button onClick={() => void create()} disabled={saving || !newName.trim()} data-testid="create-subagent-submit" className="px-3 py-1.5 rounded-lg bg-[#0052CC] text-white text-[11.5px] font-medium hover:bg-[#0043A6] disabled:opacity-40 transition-colors">
              {saving ? 'Creating…' : 'Create & Activate'}
            </button>
          </div>
        )}

        <div className="flex flex-1 min-h-0">
          <div className="w-[220px] shrink-0 border-r border-[#E2E8F0] overflow-y-auto py-2">
            {loading && <div className="px-4 py-3 text-[11px] text-[#64748B] flex items-center gap-1.5"><Loader2 size={11} className="animate-spin" /> Loading…</div>}
            {agents.map((a) => (
              <button key={a.slug} onClick={() => setSelected(a.slug)} data-testid={`subagent-item-${a.slug}`} className={`w-full text-left px-4 py-2.5 flex items-center gap-2 transition-colors ${selected === a.slug ? 'bg-[#EFF6FF] border-r-2 border-[#0052CC]' : 'hover:bg-[#F8FAFC]'}`}>
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${a.enabled ? 'bg-[#10B981]' : 'bg-[#CBD5E1]'}`} />
                <span className="min-w-0">
                  <span className="block text-[12px] font-medium text-[#0F172A] truncate">{a.title}</span>
                  <span className="block text-[10px] text-[#64748B] truncate">{a.allowedActions.length} actions · {a.enabled ? 'ON' : 'OFF'}</span>
                </span>
              </button>
            ))}
          </div>

          <div className="flex-1 min-w-0 overflow-y-auto p-5">
            {current ? (
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[15px] font-semibold text-[#0F172A]">{current.title}</div>
                    <div className="text-[11px] text-[#64748B] mt-0.5 leading-relaxed">{current.description}</div>
                  </div>
                  <button onClick={() => void toggle(current)} data-testid={`toggle-subagent-${current.slug}`} className={`shrink-0 px-2.5 py-1 rounded-full text-[10.5px] font-bold transition-colors ${current.enabled ? 'bg-[#ECFDF5] text-[#059669]' : 'bg-[#F1F5F9] text-[#64748B]'}`}>
                    {current.enabled ? 'ON' : 'OFF'}
                  </button>
                </div>

                <div>
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#475569] mb-1.5"><Zap size={11} /> Assigned Actions</div>
                  <div className="flex flex-wrap gap-1.5">
                    {current.allowedActions.map((a) => (
                      <span key={a} className="px-2 py-0.5 rounded-md bg-[#EFF6FF] text-[#0052CC] text-[10.5px] font-mono">{a}</span>
                    ))}
                    {current.allowedActions.length === 0 && <span className="text-[10.5px] text-[#94A3B8]">No actions assigned — classification-only subagent</span>}
                  </div>
                </div>

                <div>
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#475569] mb-1.5"><ShieldCheck size={11} /> Plain-English Guardrails <span className="font-normal text-[#94A3B8]">(editable — hot reloads)</span></div>
                  <textarea
                    value={editText}
                    onChange={(e) => setEditText(e.target.value)}
                    rows={10}
                    data-testid="guardrails-editor"
                    className="w-full px-3 py-2 rounded-lg border border-[#E2E8F0] text-[11.5px] font-mono leading-relaxed outline-none focus:border-[#0052CC] resize-y bg-[#F8FAFC]"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <button onClick={() => void save()} disabled={saving || editText === current.guardrails} data-testid="save-subagent" className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0052CC] text-white text-[11.5px] font-medium hover:bg-[#0043A6] disabled:opacity-40 transition-colors">
                    {saving ? <Loader2 size={11} className="animate-spin" /> : <FileText size={11} />} Save Guardrails
                  </button>
                  <span className="text-[10px] text-[#94A3B8]">writes to subagents/{current.slug}.md</span>
                </div>
              </div>
            ) : (
              <div className="text-[12px] text-[#64748B] py-8 text-center">Select a subagent to inspect its scope and guardrails</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
