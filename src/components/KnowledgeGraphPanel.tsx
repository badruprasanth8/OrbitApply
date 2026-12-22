import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import type { KnowledgeGraphNode, ProfileKnowledgeGraph } from '../types';
import { queryNodeNeighborhood } from '../lib/knowledgeGraph';

const TYPE_COLORS: Record<string, string> = {
  candidate: '#1F2937',
  company: '#0284C7',
  role: '#0066CC',
  skill: '#10B981',
  metric: '#0066CC',
  project: '#C81E68',
  education: '#8B5CF6',
  target_role: '#BE123C',
  domain: '#D97706',
};

const TYPE_LABELS: Record<string, string> = {
  candidate: 'Candidate',
  company: 'Company',
  role: 'Role',
  skill: 'Skill',
  metric: 'Metric',
  project: 'Project',
  education: 'Education',
  target_role: 'Target Role',
  domain: 'Domain',
};

type FilterId = 'all' | 'skills' | 'metrics' | 'experience' | 'targets';
const FILTERS: Array<{ id: FilterId; label: string; types: string[] }> = [
  { id: 'all', label: 'All', types: [] },
  { id: 'skills', label: 'Skills', types: ['skill'] },
  { id: 'metrics', label: 'Metrics', types: ['metric'] },
  { id: 'experience', label: 'Experience', types: ['company', 'role', 'education', 'project'] },
  { id: 'targets', label: 'Targets', types: ['target_role', 'domain'] },
];

const W = 760;
const H = 340;
const CX = W / 2;
const CY = H / 2 + 6;

interface Positioned {
  node: KnowledgeGraphNode;
  x: number;
  y: number;
  ring: number;
}

export function KnowledgeGraphPanel({
  graph,
  matchedSkills = [],
  onSelectSkill,
}: {
  graph: ProfileKnowledgeGraph;
  matchedSkills?: string[];
  onSelectSkill?: (skill: string) => void;
}) {
  const [filter, setFilter] = useState<FilterId>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const matchedSet = useMemo(() => new Set(matchedSkills.map((s) => s.toLowerCase())), [matchedSkills]);

  const { positioned, visibleEdges } = useMemo(() => {
    const center = graph.nodes.find((n) => n.type === 'candidate');
    const others = graph.nodes.filter((n) => n.type !== 'candidate');

    const activeTypes = filter === 'all' ? null : new Set(FILTERS.find((f) => f.id === filter)!.types);
    const isVisible = (n: KnowledgeGraphNode) => n.type === 'candidate' || !activeTypes || activeTypes.has(n.type);

    // ring assignment: inner ring = company/domain/role/education; outer = skill/metric/target/project
    const ringOf = (t: string) => (['company', 'domain'].includes(t) ? 1 : ['role', 'education'].includes(t) ? 1.35 : 2);

    const groups = new Map<number, KnowledgeGraphNode[]>();
    for (const n of others) {
      const r = ringOf(n.type);
      if (!groups.has(r)) groups.set(r, []);
      groups.get(r)!.push(n);
    }

    const positioned: Positioned[] = [];
    if (center && isVisible(center)) positioned.push({ node: center, x: CX, y: CY, ring: 0 });

    for (const [ring, nodes] of groups.entries()) {
      const radius = ring === 1 ? 95 : ring === 1.35 ? 128 : 152;
      const radiusY = radius * 0.62;
      nodes.forEach((n, i) => {
        if (!isVisible(n)) return;
        const angle = (i / nodes.length) * Math.PI * 2 - Math.PI / 2 + (ring === 1.35 ? 0.4 : 0);
        positioned.push({
          node: n,
          x: CX + Math.cos(angle) * radius * 1.55,
          y: CY + Math.sin(angle) * radiusY * 1.55,
          ring,
        });
      });
    }

    const posMap = new Map(positioned.map((p) => [p.node.id, p]));
    const visibleEdges = graph.edges.filter((e) => posMap.has(e.source) && posMap.has(e.target));
    return { positioned, visibleEdges, posMap };
  }, [graph, filter]);

  const posMap = useMemo(() => new Map(positioned.map((p) => [p.node.id, p])), [positioned]);
  const selected = selectedId ? graph.nodes.find((n) => n.id === selectedId) : null;
  const selectedEdges = selected ? graph.edges.filter((e) => e.source === selected.id || e.target === selected.id) : [];

  const stats = graph.stats;
  const statItems = [
    { label: 'Nodes', value: stats.nodeCount },
    { label: 'Edges', value: stats.edgeCount },
    { label: 'Verified Skills', value: stats.verifiedSkillsCount },
    { label: 'Quantified Metrics', value: stats.quantifiedMetricsCount },
    { label: 'Density', value: `${stats.graphDensityPct}%` },
    { label: 'Domains', value: stats.topDomains.length },
  ];

  return (
    <div className="surface-card overflow-hidden">
      {/* stats strip */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-2.5 border-b border-[#E2E6EA] bg-[#F8F6F2]">
        <span className="font-mono text-[11px] tracking-widest text-[#0066CC]">KNOWLEDGE GRAPH</span>
        <span className="px-1.5 py-0.5 rounded bg-[#EBF4FF] border border-[#0066CC]/30 font-mono text-[11px] text-[#0066CC]">GRAPHOLOGY · DIRECTED GRAPH</span>
        {statItems.map((s) => (
          <span key={s.label} className="font-mono text-[11px] text-[#5B6470]">
            {s.label} <span className="text-[#1F2937] tabular-nums">{s.value}</span>
          </span>
        ))}
        <div className="flex-1" />
        <div className="flex gap-1">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              onClick={() => setFilter(f.id)}
              className={`px-2 py-0.5 rounded-full text-[11px] font-medium transition-colors ${
                filter === f.id ? 'bg-[#EBF4FF] text-[#0066CC] border border-[#0066CC]/40' : 'text-[#5B6470] border border-transparent hover:text-[#1F2937]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="relative bg-white" style={{ backgroundImage: 'radial-gradient(#E5E2DC 1px, transparent 1px)', backgroundSize: '16px 16px' }}>
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full block" style={{ maxHeight: 340 }}>
          <defs>
            <radialGradient id="kgHub" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#0066CC" stopOpacity="0.5" />
              <stop offset="100%" stopColor="#0066CC" stopOpacity="0" />
            </radialGradient>
          </defs>
          {/* orbit rings */}
          {[95, 128, 152].map((r, i) => (
            <ellipse key={i} cx={CX} cy={CY} rx={r * 1.55} ry={r * 0.62 * 1.55} fill="none" stroke="#D1D5DB" strokeWidth={1} strokeDasharray="3 5" />
          ))}
          {/* hub glow */}
          <circle cx={CX} cy={CY} r={46} fill="url(#kgHub)" />

          {/* edges */}
          {visibleEdges.map((e) => {
            const a = posMap.get(e.source)!;
            const b = posMap.get(e.target)!;
            const mx = (a.x + b.x) / 2;
            const my = (a.y + b.y) / 2 - 14;
            const active = hoveredId === e.source || hoveredId === e.target || selectedId === e.source || selectedId === e.target;
            return (
              <path
                key={e.id}
                d={`M ${a.x} ${a.y} Q ${mx} ${my} ${b.x} ${b.y}`}
                fill="none"
                stroke={active ? 'rgba(0,102,204,0.45)' : 'rgba(16,24,40,0.10)'}
                strokeWidth={active ? 1.6 : 1}
                className="transition-all duration-200"
              />
            );
          })}

          {/* nodes */}
          {positioned.map(({ node, x, y }) => {
            const color = TYPE_COLORS[node.type] ?? '#5B6470';
            const isMatched = node.type === 'skill' && matchedSet.has(node.label.toLowerCase());
            const isSelected = selectedId === node.id;
            const r = node.type === 'candidate' ? 17 : Math.max(5.5, 4 + node.weight * 0.9);
            return (
              <g
                key={node.id}
                transform={`translate(${x},${y})`}
                className="cursor-pointer"
                onMouseEnter={() => setHoveredId(node.id)}
                onMouseLeave={() => setHoveredId(null)}
                onClick={() => {
                  setSelectedId(isSelected ? null : node.id);
                  if (node.type === 'skill') onSelectSkill?.(node.label);
                }}
              >
                {(isMatched || isSelected) && (
                  <circle r={r + 5} fill="none" stroke={isMatched ? '#10B981' : '#0066CC'} strokeWidth={1.4} strokeOpacity={0.7} strokeDasharray={isMatched ? undefined : '2 3'} />
                )}
                <circle
                  r={r}
                  fill={node.type === 'candidate' ? '#0066CC' : `${color}22`}
                  stroke={color}
                  strokeWidth={node.verified ? 1.6 : 1}
                  strokeDasharray={node.verified ? undefined : '2 2'}
                />
                {node.type === 'metric' && (
                  <text textAnchor="middle" dy="3" fontSize="6.5" fill={color} fontFamily="monospace" fontWeight="700">
                    {node.label.length > 5 ? node.label.slice(0, 5) : node.label}
                  </text>
                )}
                <text
                  textAnchor="middle"
                  dy={r + 10}
                  fontSize="8.5"
                  fill={isMatched ? '#10B981' : hoveredId === node.id ? '#1F2937' : '#5B6470'}
                  fontFamily="'JetBrains Mono', monospace"
                  style={{ pointerEvents: 'none' }}
                >
                  {node.label.length > 18 ? `${node.label.slice(0, 17)}…` : node.label}
                </text>
              </g>
            );
          })}
          {/* center label */}
          <text x={CX} y={CY + 3} textAnchor="middle" fontSize="9" fill="#1F2937" fontWeight="700" fontFamily="'Space Grotesk', sans-serif" style={{ pointerEvents: 'none' }}>
            {graph.nodes.find((n) => n.type === 'candidate')?.label.split(' ')[0] ?? 'You'}
          </text>
        </svg>

        {/* inspector card */}
        {selected && (
          <motion.div
            key={selected.id}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ type: 'spring', stiffness: 380, damping: 30 }}
            className="absolute bottom-3 left-3 right-3 sm:left-auto sm:right-4 sm:w-80 rounded-md border border-[#E2E6EA] bg-[#FFFFFF]/95 backdrop-blur-xl shadow-2xl p-3.5"
          >
            <div className="flex items-center justify-between mb-1.5">
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: TYPE_COLORS[selected.type] }} />
                <span className="text-xs font-semibold text-[#1F2937] truncate">{selected.label}</span>
              </div>
              <button onClick={() => setSelectedId(null)} className="text-[#5B6470] hover:text-[#1F2937] text-xs px-1">×</button>
            </div>
            <div className="flex items-center gap-2 mb-2 flex-wrap">
              <span className="px-1.5 py-0.5 rounded bg-[#F1F3F5] border border-[#E2E6EA] font-mono text-[11px] text-[#5B6470]">{TYPE_LABELS[selected.type]}</span>
              <span className="font-mono text-[11px] text-[#5B6470] tabular-nums">weight {selected.weight}</span>
              <span className="font-mono text-[11px] text-[#5B6470] tabular-nums">{selectedEdges.length} edges</span>
              <span className="font-mono text-[11px] text-[#0066CC] tabular-nums">centrality {Math.round((selected.centrality ?? 0) * 100)}%</span>
              {selected.verified && (
                <span className="px-1.5 py-0.5 rounded bg-emerald-400/15 border border-emerald-400/30 font-mono text-[11px] text-[#10B981]">Verified in Profile ✓</span>
              )}
              {selected.type === 'skill' && matchedSet.has(selected.label.toLowerCase()) && (
                <span className="px-1.5 py-0.5 rounded bg-emerald-400/15 border border-emerald-400/40 font-mono text-[11px] text-[#10B981]">JD MATCH</span>
              )}
            </div>
            {(() => {
              const nb = queryNodeNeighborhood(graph, selected.id);
              if (nb.incoming.length + nb.outgoing.length === 0) return null;
              const neighbors = [...nb.outgoing, ...nb.incoming.filter((x) => !nb.outgoing.some((o) => o.id === x.id))].slice(0, 6);
              return (
                <div className="flex flex-wrap items-center gap-1 mb-2">
                  <span className="font-mono text-[11px] text-[#5B6470] mr-0.5">neighbors:</span>
                  {neighbors.map((n) => (
                    <span key={n.id} className="px-1.5 py-0.5 rounded bg-[#F1F3F5] border border-[#E2E6EA] font-mono text-[11px]" style={{ color: TYPE_COLORS[n.type] }}>
                      {n.label.length > 14 ? n.label.slice(0, 13) + '…' : n.label}
                    </span>
                  ))}
                </div>
              );
            })()}
            {selected.evidence.length > 0 ? (
              <div className="space-y-1 max-h-28 overflow-y-auto">
                {selected.evidence.map((ev, i) => (
                  <div key={i} className="text-[11px] text-[#5B6470] leading-snug border-l-2 pl-2" style={{ borderColor: TYPE_COLORS[selected.type] }}>
                    {ev}
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-[11px] text-[#5B6470] italic">No direct evidence bullets — declared skill without experience backing.</div>
            )}
          </motion.div>
        )}
      </div>
    </div>
  );
}
