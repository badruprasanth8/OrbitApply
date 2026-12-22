import { useEffect, useState } from 'react';
import { Server, Cpu, Globe2, Bot, AlertTriangle, Check, Loader2 } from 'lucide-react';

type ServiceStatus = {
  id: string;
  label: string;
  url: string | null;
  port: number | null;
  status: 'online' | 'offline' | 'disabled';
  optional?: boolean;
  detail: string | null;
};

type LowSpec = {
  lowSpec: boolean;
  reasons: string[];
  recommendation: string | null;
  workerCap: number | null;
};

type ProviderInfo = { id: string; label: string; cost: string; needsKey: boolean };

const SERVICE_ICONS: Record<string, typeof Server> = {
  frontend: Globe2,
  backend: Server,
  'model-server': Cpu,
  'job-runner': Bot,
};

/** OrbitApply v2 — 4-service topology status + LLM provider config editor (AI Lab). */
export function ServiceTopologyPanel({ notify }: { notify: (msg: string) => void }) {
  const [services, setServices] = useState<ServiceStatus[]>([]);
  const [lowSpec, setLowSpec] = useState<LowSpec | null>(null);
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [activeProvider, setActiveProvider] = useState<string>('');
  const [savingProvider, setSavingProvider] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const refresh = async () => {
    try {
      const [statusRes, configRes] = await Promise.all([
        fetch('http://localhost:4177/api/services/status').then((r) => r.json()),
        fetch('http://localhost:4177/api/config/platform').then((r) => r.json()),
      ]);
      if (statusRes?.ok) {
        setServices(statusRes.services ?? []);
        setLowSpec(statusRes.lowSpec ?? null);
      }
      if (configRes?.ok) {
        setProviders(configRes.providers?.providers ?? []);
        setActiveProvider(configRes.providers?.active?.id ?? '');
      }
      setLoaded(true);
    } catch {
      setLoaded(true);
    }
  };

  useEffect(() => {
    void refresh();
    const t = setInterval(refresh, 15000);
    return () => clearInterval(t);
  }, []);

  const switchProvider = async (id: string) => {
    setActiveProvider(id);
    setSavingProvider(true);
    try {
      const res = await fetch('http://localhost:4177/api/config/platform', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ patch: { llm: { active_provider: id } } }),
      }).then((r) => r.json());
      if (res?.ok) notify(`LLM provider switched to ${id.replace(/_/g, ' ')} — saved to orbitapply.config.toml`);
      else notify(`Provider switch failed: ${res?.error ?? 'unknown'}`);
    } catch (err) {
      notify(`Provider switch failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSavingProvider(false);
    }
  };

  if (!loaded) return null;

  return (
    <div className="rounded-xl border border-[#E2E8F0] bg-white p-4" data-testid="service-topology-panel">
      <div className="flex items-center justify-between mb-3">
        <div>
          <h3 className="text-sm font-bold text-[#1F2937]">Platform Services</h3>
          <p className="text-[11px] text-[#5B6470]">Open-core 4-service topology — low-spec hosts run frontend + backend only</p>
        </div>
        <button onClick={() => void refresh()} className="text-[11px] text-[#0066CC] hover:underline">Refresh</button>
      </div>

      {lowSpec?.lowSpec && (
        <div className="mb-3 flex items-start gap-2.5 rounded-lg border border-[#F59E0B]/40 bg-[#FFFBEB] px-3 py-2.5" data-testid="low-spec-banner">
          <AlertTriangle size={15} className="text-[#B45309] shrink-0 mt-0.5" />
          <div>
            <div className="text-xs font-semibold text-[#B45309]">Low-Spec Hardware Notice</div>
            <div className="text-[11px] text-[#92400E] leading-relaxed">{lowSpec.recommendation}</div>
            <div className="text-[10px] text-[#B45309]/70 mt-0.5">{lowSpec.reasons.join(' · ')}</div>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-2.5 mb-4">
        {services.map((svc) => {
          const Icon = SERVICE_ICONS[svc.id] ?? Server;
          const online = svc.status === 'online';
          return (
            <div key={svc.id} className="flex items-center gap-2.5 rounded-lg border border-[#F1F3F5] px-3 py-2.5" data-testid={`service-card-${svc.id}`}>
              <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${online ? 'bg-[#0066CC]/8 text-[#0066CC]' : 'bg-[#F1F3F5] text-[#98A2B3]'}`}>
                <Icon size={15} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-[#1F2937] truncate">{svc.label}</div>
                <div className="text-[10px] text-[#98A2B3] truncate">{svc.url ?? svc.detail ?? 'in-process'}</div>
              </div>
              <span className={`flex items-center gap-1 text-[10px] font-medium ${online ? 'text-emerald-600' : svc.status === 'disabled' ? 'text-[#98A2B3]' : 'text-[#B45309]'}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${online ? 'bg-emerald-500' : svc.status === 'disabled' ? 'bg-[#CBD5E1]' : 'bg-[#F59E0B]'}`} />
                {svc.status}{svc.optional && !online ? ' (optional)' : ''}
              </span>
            </div>
          );
        })}
      </div>

      <div className="border-t border-[#F1F3F5] pt-3">
        <div className="flex items-center gap-2 mb-2">
          <h4 className="text-xs font-bold text-[#1F2937]">LLM Provider</h4>
          {savingProvider && <Loader2 size={12} className="animate-spin text-[#0066CC]" />}
        </div>
        <div className="space-y-1.5">
          {providers.map((p) => {
            const active = p.id === activeProvider;
            return (
              <button
                key={p.id}
                data-testid={`provider-${p.id}`}
                onClick={() => void switchProvider(p.id)}
                disabled={savingProvider}
                className={`w-full flex items-center gap-2.5 rounded-lg border px-3 py-2 text-left transition-colors ${
                  active ? 'border-[#0066CC] bg-[#0066CC]/4' : 'border-[#F1F3F5] hover:border-[#E2E8F0]'
                }`}
              >
                <span className={`w-4 h-4 rounded-full border flex items-center justify-center ${active ? 'border-[#0066CC] bg-[#0066CC]' : 'border-[#CBD5E1]'}`}>
                  {active && <Check size={10} className="text-white" />}
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-xs font-medium text-[#1F2937]">{p.label}</span>
                  <span className="block text-[10px] text-[#98A2B3]">{p.cost}{p.needsKey ? ' · API key required' : ''}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
