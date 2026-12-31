import { useEffect, useRef, useState } from 'react';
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

type ProviderInfo = {
  id: string;
  label: string;
  cost: string;
  needsKey: boolean;
  baseUrl?: string;
  model?: string;
  deployment?: string;
  hasKey?: boolean;
};

const SERVICE_ICONS: Record<string, typeof Server> = {
  frontend: Globe2,
  backend: Server,
  'model-server': Cpu,
  'job-runner': Bot,
};

/** resume-scan v2 — 4-service topology status + LLM provider config editor (AI Lab). */
export function ServiceTopologyPanel({ notify }: { notify: (msg: string) => void }) {
  const [services, setServices] = useState<ServiceStatus[]>([]);
  const [lowSpec, setLowSpec] = useState<LowSpec | null>(null);
  const [providers, setProviders] = useState<ProviderInfo[]>([]);
  const [activeProvider, setActiveProvider] = useState<string>('');
  const [savingProvider, setSavingProvider] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [hosted, setHosted] = useState(false);
  const [managedInference, setManagedInference] = useState(false);
  const provisionedProvider = useRef<string>('');

  const refresh = async () => {
    try {
      const [statusRes, configRes] = await Promise.all([
        fetch('/api/services/status').then((r) => r.json()),
        fetch('/api/config/platform').then((r) => r.json()),
      ]);
      if (statusRes?.ok) {
        setServices(statusRes.services ?? []);
        setLowSpec(statusRes.lowSpec ?? null);
      }
      if (configRes?.ok) {
        setProviders(configRes.providers?.providers ?? []);
        setActiveProvider(configRes.providers?.active?.id ?? '');
        setHosted(configRes.hosted === true);
        setManagedInference(configRes.managedInference === true);
        if (!provisionedProvider.current) provisionedProvider.current = configRes.providers?.active?.id ?? '';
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
    // managed-inference lockdown: no selection is user-switchable — the backend
    // rejects every llm write, so selecting anything would render instructions
    // for a provider the workspace does not run. say so and change nothing.
    if (managedInference) {
      notify('Managed inference — this workspace runs on the service-shared AI key with a daily budget; provider switching is not available on the hosted service');
      return;
    }
    // hosted trap-guard: switching the backend to a key-needing external
    // provider breaks inference immediately — hosted is shared-tier-only and
    // accepts no keys yet. select it in the ui so the coming-soon panel shows,
    // but never persist the switch.
    if (hosted) {
      const target = providers.find((p) => p.id === id);
      const sharedFamily = ['local_model_server', 'lmstudio', 'ollama', 'docker'].some((x) => id.includes(x));
      if (target?.needsKey && !sharedFamily) {
        setActiveProvider(id);
        notify('Bring-your-own-key is coming soon to hosted workspaces — your provider was not switched');
        return;
      }
    }
    setActiveProvider(id);
    setSavingProvider(true);
    try {
      const res = await fetch('/api/config/platform', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ patch: { llm: { active_provider: id } } }),
      }).then((r) => r.json());
      if (res?.ok) notify(`LLM provider switched to ${id.replace(/_/g, ' ')} — saved to resume-scan.config.toml`);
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
          <h3 className="text-sm font-bold text-[#0F172A]">{hosted ? 'AI Provider' : 'Platform Services'}</h3>
          <p className="text-[11px] text-[#475569]">{hosted ? 'AI runs on the hosted service — bring your own cloud key to skip the free-tier queue' : 'Local & cloud setup — lightweight devices run the essentials only'}</p>
        </div>
        <button onClick={() => void refresh()} className="text-[11px] text-[#0052CC] hover:underline">Refresh</button>
      </div>

      {!hosted && lowSpec?.lowSpec && (
        <div className="mb-3 flex items-start gap-2.5 rounded-lg border border-[#F59E0B]/40 bg-[#FFFBEB] px-3 py-2.5" data-testid="low-spec-banner">
          <AlertTriangle size={15} className="text-[#B45309] shrink-0 mt-0.5" />
          <div>
            <div className="text-xs font-semibold text-[#B45309]">Low-Spec Hardware Notice</div>
            <div className="text-[11px] text-[#92400E] leading-relaxed">{lowSpec.recommendation}</div>
            <div className="text-[10px] text-[#B45309]/70 mt-0.5">{lowSpec.reasons.join(' · ')}</div>
          </div>
        </div>
      )}

      {!hosted && <div className="grid grid-cols-2 gap-2.5 mb-4">
        {services.map((svc) => {
          const Icon = SERVICE_ICONS[svc.id] ?? Server;
          const online = svc.status === 'online';
          return (
            <div key={svc.id} className="flex items-center gap-2.5 rounded-lg border border-[#F1F3F5] px-3 py-2.5" data-testid={`service-card-${svc.id}`}>
              <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${online ? 'bg-[#0052CC]/8 text-[#0052CC]' : 'bg-[#F1F3F5] text-[#98A2B3]'}`}>
                <Icon size={15} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-[#0F172A] truncate">{svc.label}</div>
                <div className="text-[10px] text-[#98A2B3] truncate">{svc.url ?? (svc.detail ? svc.detail.replace(/fetch failed|TypeError|ECONNREFUSED.*/gi, 'not reachable — start it or connect a cloud provider in Settings') : 'in-process')}</div>
              </div>
              <span className={`flex items-center gap-1 text-[10px] font-medium ${online ? 'text-emerald-600' : svc.status === 'disabled' ? 'text-[#98A2B3]' : 'text-[#B45309]'}`}>
                <span className={`w-1.5 h-1.5 rounded-full ${online ? 'bg-emerald-500' : svc.status === 'disabled' ? 'bg-[#CBD5E1]' : 'bg-[#F59E0B]'}`} />
                {svc.status}{svc.optional && !online ? ' (optional)' : ''}
              </span>
            </div>
          );
        })}
      </div>}

      <div className="border-t border-[#F1F3F5] pt-3">
        <div className="flex items-center gap-2 mb-2">
          {!hosted && <h4 className="text-xs font-bold text-[#0F172A]">AI Provider</h4>}
          {savingProvider && <Loader2 size={12} className="animate-spin text-[#0052CC]" />}
        </div>
        <div className="space-y-1.5">
          {providers.filter((p) => !hosted || p.id === provisionedProvider.current || !['local_model_server', 'lmstudio', 'ollama', 'docker'].some((x) => p.id.includes(x))).map((p) => {
            const active = p.id === activeProvider;
            return (
              <button
                key={p.id}
                data-testid={`provider-${p.id}`}
                onClick={() => void switchProvider(p.id)}
                disabled={savingProvider}
                className={`w-full flex items-center gap-2.5 rounded-lg border px-3 py-2 text-left transition-colors ${
                  active ? 'border-[#0052CC] bg-[#0052CC]/4' : 'border-[#F1F3F5] hover:border-[#E2E8F0]'
                }`}
              >
                <span className={`w-4 h-4 rounded-full border flex items-center justify-center ${active ? 'border-[#0052CC] bg-[#0052CC]' : 'border-[#CBD5E1]'}`}>
                  {active && <Check size={10} className="text-white" />}
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-xs font-medium text-[#0F172A]">{hosted && p.id === provisionedProvider.current && ['local_model_server', 'lmstudio', 'ollama', 'docker'].some((x) => p.id.includes(x)) ? 'Hosted AI (free tier)' : p.label}</span>
                  <span className="block text-[10px] text-[#98A2B3]">{hosted && p.id === provisionedProvider.current && ['local_model_server', 'lmstudio', 'ollama', 'docker'].some((x) => p.id.includes(x)) ? 'free · shared tier' : p.cost}{p.needsKey ? (p.hasKey ? ' · key configured' : ' · API key required') : ''}</span>
                </span>
              </button>
            );
          })}
        </div>
        {activeProvider && activeProvider !== 'byo_hbs_paste' && (
          <ProviderConfigForm
            key={activeProvider}
            provider={providers.find((p) => p.id === activeProvider) ?? null}
            notify={notify}
            hosted={hosted}
            managedInference={managedInference}
          />
        )}
        {activeProvider === 'byo_hbs_paste' && (
          <p className="mt-3 text-[11px] text-[#64748B] leading-relaxed rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] px-3 py-2.5">
            Copy-paste mode needs no connection or key — resume-scan prepares the prompt, you paste it into ChatGPT or Gemini web, and paste the answer back. {hosted ? 'No inference runs on resume-scan servers except what you paste yourself.' : 'Nothing leaves your machine except what you paste yourself.'}
          </p>
        )}
      </div>
    </div>
  );
}

function ProviderConfigForm({ provider, notify, hosted = false, managedInference = false }: { provider: ProviderInfo | null; notify: (msg: string) => void; hosted?: boolean; managedInference?: boolean }) {
  const [baseUrl, setBaseUrl] = useState(provider?.baseUrl ?? '');
  const [model, setModel] = useState(provider?.deployment || provider?.model || '');
  const [apiKey, setApiKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; detail: string } | null>(null);

  if (!provider) return null;
  const isAzure = provider.id === 'azure_openai';
  // hosted is shared-tier-only for now: the key entry for external providers
  // is a preview, not a live control — letting users save keys here implied a
  // BYOK path the hosted service doesn't honor yet
  const sharedProvisioned = ['local_model_server', 'lmstudio', 'ollama', 'docker'].some((x) => provider.id.includes(x));
  if (managedInference) {
    // the lockdown reality: one shared metered key for every workspace — no
    // provider is user-configurable, whichever one is selected. render this
    // uniformly instead of the stale 'coming soon' byok promise.
    return (
      <div className="mt-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3.5" data-testid="managed-inference-panel">
        <div className="text-xs font-semibold text-[#0F172A]">Managed inference — shared service key</div>
        <p className="text-[11px] text-[#64748B] leading-relaxed mt-1">
          This workspace runs on the service-shared AI with a daily usage budget — there is nothing to connect or configure.
          When the budget is reached, AI features pause honestly until midnight UTC rather than failing silently.
        </p>
      </div>
    );
  }
  if (hosted && sharedProvisioned) {
    // the connection form is meaningless in a hosted tenant — localhost is the
    // container, not the user's machine, and the shared model is managed by
    // the service. say so honestly instead of offering a dead control.
    return (
      <div className="mt-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3.5" data-testid="shared-provider-managed">
        <div className="text-xs font-semibold text-[#0F172A]">Managed by the service</div>
        <p className="text-[11px] text-[#64748B] leading-relaxed mt-1">
          Hosted AI runs on resume-scan infrastructure — there is nothing to connect or configure.
          Free tier covers 10 AI operations per day; bring-your-own-key is coming soon.
        </p>
      </div>
    );
  }
  if (hosted && provider.needsKey && !sharedProvisioned) {
    return (
      <div className="mt-3 rounded-lg border border-dashed border-[#E2E8F0] bg-[#F8FAFC] px-4 py-3.5" data-testid="byok-coming-soon">
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-[#0F172A]">Bring your own {provider.label} key</span>
          <span className="px-1.5 py-0.5 rounded bg-[#EBF4FF] text-[#0052CC] text-[10px] font-mono font-semibold">COMING SOON</span>
        </div>
        <p className="text-[11px] text-[#64748B] leading-relaxed mt-1.5">
          Hosted workspaces run on the shared free-tier model for now — your own provider keys aren't accepted yet.
          Everything stays free within the daily cap while we finish the BYOK metering path.
        </p>
      </div>
    );
  }

  const save = async () => {
    setSaving(true);
    try {
      const body: Record<string, unknown> = {
        base_url: baseUrl.trim(),
        ...(isAzure ? { deployment: model.trim() } : { model: model.trim() }),
      };
      if (apiKey.trim()) body.api_key = apiKey.trim();
      const res = await fetch('/api/config/platform', {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ patch: { llm: { [provider.id]: body } } }),
      }).then((r) => r.json());
      if (res?.ok) {
        notify(`${provider.label} settings saved — stored in resume-scan.config.toml`);
        setApiKey('');
      } else {
        notify(`Save failed: ${res?.error ?? 'unknown'}`);
      }
    } catch (err) {
      notify(`Save failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setSaving(false);
    }
  };

  const test = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch('/api/config/platform/test-provider', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ providerId: provider.id }),
      }).then((r) => r.json());
      setTestResult({
        ok: Boolean(res?.reachable) && res?.authenticated !== false,
        detail: res?.detail ?? res?.error ?? 'No detail returned',
      });
    } catch (err) {
      setTestResult({ ok: false, detail: `Test failed: ${err instanceof Error ? err.message : String(err)}` });
    } finally {
      setTesting(false);
    }
  };

  const inputCls = 'w-full bg-[#F8FAFC] border border-[#E2E8F0] rounded-md px-3 py-2 text-sm text-[#0F172A] outline-none focus:border-[#0052CC] transition-colors';

  return (
    <div className="mt-3 rounded-lg border border-[#E2E8F0] bg-[#FAFBFC] p-3.5 space-y-2.5" data-testid="provider-config-form">
      <div className="text-[11px] font-semibold text-[#0F172A]">{provider.label} connection</div>
      <div>
        <label className="block text-[10px] font-medium text-[#64748B] mb-1">Base URL</label>
        <input
          className={inputCls}
          data-testid="provider-base-url"
          value={baseUrl}
          onChange={(e) => setBaseUrl(e.target.value)}
          placeholder={isAzure ? 'https://your-resource.openai.azure.com' : provider.id === 'local_model_server' ? 'http://127.0.0.1:8000' : 'https://api.openai.com'}
        />
      </div>
      <div>
        <label className="block text-[10px] font-medium text-[#64748B] mb-1">{isAzure ? 'Deployment Name' : 'Model'}</label>
        <input
          className={inputCls}
          data-testid="provider-model"
          value={model}
          onChange={(e) => setModel(e.target.value)}
          placeholder={isAzure ? 'gpt-4o-deployment' : provider.id === 'anthropic' ? 'claude-sonnet-4-5' : 'gpt-4o-mini'}
        />
      </div>
      {provider.needsKey && (
        <div>
          <label className="block text-[10px] font-medium text-[#64748B] mb-1">API Key</label>
          <input
            className={inputCls}
            data-testid="provider-api-key"
            type="password"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={provider.hasKey ? 'Key configured — enter a new one to replace' : 'Paste your API key'}
          />
          <p className="text-[10px] text-[#94A3B8] mt-1">Stored locally in resume-scan.config.toml — never sent anywhere except the provider itself.</p>
        </div>
      )}
      <div className="flex items-center gap-2 pt-1">
        <button
          onClick={() => void save()}
          disabled={saving}
          data-testid="provider-save"
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0052CC] text-white text-xs font-semibold hover:bg-[#0747A6] transition-colors disabled:opacity-40"
        >
          {saving ? <Loader2 size={12} className="animate-spin" /> : <Check size={12} />} Save settings
        </button>
        <button
          onClick={() => void test()}
          disabled={testing}
          data-testid="provider-test"
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#E2E8F0] text-[#334155] text-xs font-medium hover:bg-[#F1F5F9] transition-colors disabled:opacity-40"
        >
          {testing ? <Loader2 size={12} className="animate-spin" /> : null} Test Connection
        </button>
      </div>
      {testResult && (
        <div
          data-testid="provider-test-result"
          className={`text-[11px] leading-relaxed rounded-lg border px-3 py-2 ${
            testResult.ok ? 'border-emerald-200 bg-[#ECFDF5] text-[#047857]' : 'border-amber-200 bg-[#FFFBEB] text-[#92400E]'
          }`}
        >
          {testResult.detail}
        </div>
      )}
    </div>
  );
}
