import { DirectedGraph } from 'graphology';
import type {
  KnowledgeGraphEdge,
  KnowledgeGraphNode,
  ProfileKnowledgeGraph,
  ResumeProfile,
} from '../types';

export const DOMAIN_MAP: Array<{ domain: string; keywords: string[] }> = [
  { domain: 'Cloud & DevOps', keywords: ['aws', 'azure', 'gcp', 'kubernetes', 'docker', 'terraform', 'devops', 'ci/cd', 'cloud', 'lambda', 'serverless', 'helm'] },
  { domain: 'Frontend & Motion', keywords: ['react', 'vue', 'angular', 'typescript', 'javascript', 'css', 'webgl', 'framer', 'animation', 'next.js', 'frontend', 'tailwind'] },
  { domain: 'AI & Data', keywords: ['python', 'pytorch', 'tensorflow', 'ml', 'machine learning', 'ai', 'llm', 'data', 'pandas', 'onnx', 'nlp', 'embeddings'] },
  { domain: 'Backend & Systems', keywords: ['node.js', 'rust', 'go', 'java', 'postgresql', 'redis', 'graphql', 'api', 'microservices', 'sql', 'kafka', 'backend'] },
  { domain: 'Product & Architecture', keywords: ['architecture', 'system design', 'leadership', 'mentoring', 'product', 'roadmap', 'agile', 'strategy'] },
  // non-tech domains (#377) — the graph is the autopilot's picture of who the
  // user IS; a teacher watching it light up 'Backend & Systems' nodes learns
  // the product wasn't built for them. mass-market professions are first-class.
  { domain: 'Education & Training', keywords: ['teacher', 'teaching', 'education', 'curriculum', 'pedagogy', 'classroom', 'students', 'lesson', 'school', 'tutor', 'training'] },
  { domain: 'Healthcare & Clinical', keywords: ['nurse', 'nursing', 'patient', 'clinical', 'hospital', 'medical', 'doctor', 'healthcare', 'pharmacy', 'diagnosis', 'care'] },
  { domain: 'Finance & Accounting', keywords: ['accounting', 'accountant', 'audit', 'tax', 'finance', 'bookkeeping', 'gst', 'payroll', 'reconciliation', 'ca ', 'cfa'] },
  { domain: 'Sales & Business Development', keywords: ['sales', 'business development', 'pipeline', 'crm', 'quota', 'negotiation', 'account executive', 'lead generation'] },
  { domain: 'Marketing & Content', keywords: ['marketing', 'seo', 'content', 'social media', 'branding', 'campaigns', 'copywriting', 'digital marketing'] },
  { domain: 'Operations & Logistics', keywords: ['operations', 'logistics', 'supply chain', 'procurement', 'warehouse', 'inventory', 'fleet', 'vendor'] },
  { domain: 'HR & Recruitment', keywords: ['recruitment', 'recruiter', 'hr', 'human resources', 'talent acquisition', 'onboarding', 'payroll', 'employee engagement'] },
  { domain: 'Hospitality & Service', keywords: ['hospitality', 'hotel', 'restaurant', 'culinary', 'front desk', 'guest', 'housekeeping', 'food service'] },
  { domain: 'Legal & Compliance', keywords: ['legal', 'law', 'compliance', 'contracts', 'litigation', 'regulatory', 'advocate', 'paralegal'] },
  { domain: 'Manufacturing & Skilled Trades', keywords: ['manufacturing', 'production', 'machining', 'welding', 'assembly', 'quality control', 'plant', 'maintenance', 'technician'] },
];

export function isQuantifiedMetricBullet(text: string): boolean {
  return /\d+%|\$\d|\d+x|\d+\+|\b\d{2,}\b|\d/.test(text);
}

function slug(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
}

export function collectSkillEvidence(profile: ResumeProfile, skill: string): string[] {
  const needle = skill.toLowerCase();
  const evidence: string[] = [];
  const scan = (text: string, origin: string) => {
    if (text.toLowerCase().includes(needle)) evidence.push(`${origin}: ${text.trim()}`);
  };
  for (const exp of profile.experience) {
    for (const h of exp.highlights) {
      if (h.trim()) scan(h, exp.company ? `${exp.company}` : 'Experience');
    }
  }
  if (profile.summary) scan(profile.summary, 'Summary');
  for (const sec of profile.extraSections ?? []) {
    for (const item of sec.items) {
      if (item.description) scan(item.description, sec.title);
    }
  }
  return evidence.slice(0, 4);
}

interface NodeSeed {
  id: string;
  type: KnowledgeGraphNode['type'];
  label: string;
  weight: number;
  evidence: string[];
  verified: boolean;
}

interface GraphBuild {
  g: DirectedGraph;
  seeds: Map<string, NodeSeed>;
  companiesCount: number;
  quantifiedMetricsCount: number;
  verifiedSkillsCount: number;
  topDomains: string[];
}

function seedGraph(profile: ResumeProfile, fallbackName = 'Candidate'): GraphBuild {
  const g = new DirectedGraph({ multi: false });
  const seeds = new Map<string, NodeSeed>();
  let companiesCount = 0;
  let quantifiedMetricsCount = 0;
  let verifiedSkillsCount = 0;

  const addNode = (seed: NodeSeed) => {
    const existing = seeds.get(seed.id);
    if (existing) {
      if (existing.weight < 8) existing.weight += 1;
      return existing;
    }
    seeds.set(seed.id, seed);
    if (!g.hasNode(seed.id)) g.addNode(seed.id, { ...seed });
    return seed;
  };
  const addEdge = (source: string, target: string, relation: KnowledgeGraphEdge['relation']) => {
    if (!g.hasNode(source) || !g.hasNode(target)) return;
    const key = `${source}->${target}:${relation}`;
    if (!g.hasEdge(source, target)) {
      g.addEdge(source, target, { relation, key });
    }
  };

  const candidateId = 'node-candidate';
  addNode({
    id: candidateId,
    type: 'candidate',
    label: profile.fullName || fallbackName,
    weight: 10,
    evidence: [profile.headline, `${profile.yearsExperience} years experience`].filter(Boolean),
    verified: true,
  });

  // Experience: company + role + metrics
  const roleHighlights = new Map<string, string[]>();
  for (const [ei, exp] of profile.experience.entries()) {
    if (!exp.company && !exp.role) continue;
    const companyId = `node-company-${slug(exp.company || `co-${ei}`)}`;
    addNode({
      id: companyId,
      type: 'company',
      label: exp.company || 'Company',
      weight: 4,
      evidence: [`${exp.role} (${exp.duration})`],
      verified: true,
    });
    companiesCount += 1;

    const roleId = `node-role-${ei}`;
    addNode({
      id: roleId,
      type: 'role',
      label: exp.role || 'Role',
      weight: 5,
      evidence: [exp.duration, ...exp.highlights.filter(Boolean).slice(0, 2)].filter(Boolean),
      verified: true,
    });
    roleHighlights.set(roleId, exp.highlights.filter(Boolean));
    addEdge(candidateId, companyId, 'WORKED_AT');
    addEdge(companyId, roleId, 'WORKED_AT');

    for (const [hi, h] of exp.highlights.entries()) {
      if (!h.trim() || !isQuantifiedMetricBullet(h)) continue;
      const metricId = `node-metric-${ei}-${hi}`;
      const match = h.match(/(\d+(?:\.\d+)?%|\$[\d,.]+[kKmM]?|\d+x|\d+\+|\d+(?:\.\d+)?)/);
      addNode({
        id: metricId,
        type: 'metric',
        label: match ? match[0] : 'metric',
        weight: 3,
        evidence: [h.trim()],
        verified: true,
      });
      addEdge(roleId, metricId, 'DELIVERED_METRIC');
      quantifiedMetricsCount += 1;
    }
  }

  // Skills with evidence + role cross-edges
  for (const [si, skill] of profile.skills.entries()) {
    const evidence = collectSkillEvidence(profile, skill);
    const verified = evidence.length > 0;
    if (verified) verifiedSkillsCount += 1;
    const skillId = `node-skill-${slug(skill) || si}`;
    addNode({
      id: skillId,
      type: 'skill',
      label: skill,
      weight: 2 + Math.min(4, evidence.length * 2),
      evidence,
      verified,
    });
    addEdge(candidateId, skillId, 'PROVEN_SKILL');

    // cross-edge: role -> skill whenever that role's highlights mention the skill
    const needle = skill.toLowerCase();
    for (const [roleId, highlights] of roleHighlights.entries()) {
      if (highlights.some((h) => h.toLowerCase().includes(needle))) {
        addEdge(roleId, skillId, 'PROVEN_SKILL');
      }
    }
  }

  // Domains
  const corpus = [profile.headline, profile.summary, ...profile.skills, ...profile.targetRoles].join(' ').toLowerCase();
  const domainScores = new Map<string, number>();
  for (const { domain, keywords } of DOMAIN_MAP) {
    const hits = keywords.filter((k) => corpus.includes(k)).length;
    if (hits > 0) domainScores.set(domain, hits);
  }
  const topDomains = [...domainScores.entries()].sort((a, b) => b[1] - a[1]).map(([d]) => d);
  for (const domain of topDomains) {
    const domainId = `node-domain-${slug(domain)}`;
    addNode({
      id: domainId,
      type: 'domain',
      label: domain,
      weight: 3 + (domainScores.get(domain) ?? 0),
      evidence: [`Inferred from ${domainScores.get(domain)} skill/headline signals`],
      verified: true,
    });
    addEdge(candidateId, domainId, 'IN_DOMAIN');
  }

  // Target roles
  for (const [ti, target] of (profile.targetRoles ?? []).entries()) {
    if (!target.trim()) continue;
    const targetId = `node-target-${ti}`;
    addNode({
      id: targetId,
      type: 'target_role',
      label: target,
      weight: 3,
      evidence: ['Declared target role in profile'],
      verified: true,
    });
    addEdge(candidateId, targetId, 'TARGETING');
  }

  // Education
  if (profile.education.trim()) {
    const eduId = 'node-education-0';
    addNode({
      id: eduId,
      type: 'education',
      label: profile.education.slice(0, 60),
      weight: 3,
      evidence: [profile.education],
      verified: true,
    });
    addEdge(candidateId, eduId, 'EDUCATED_AT');
  }

  // Extra sections -> projects
  for (const sec of profile.extraSections ?? []) {
    for (const [ii, item] of sec.items.entries()) {
      if (!item.heading.trim()) continue;
      const projId = `node-project-${slug(sec.key)}-${ii}`;
      addNode({
        id: projId,
        type: 'project',
        label: item.heading,
        weight: 2,
        evidence: [item.subheading, item.description].filter(Boolean),
        verified: true,
      });
      addEdge(candidateId, projId, 'BUILT_PROJECT');
    }
  }

  return { g, seeds, companiesCount, quantifiedMetricsCount, verifiedSkillsCount, topDomains };
}

export function buildGraphologyInstance(profile: ResumeProfile): DirectedGraph {
  return seedGraph(profile).g;
}

/* ---------- instance cache for O(1) queries ---------- */
const instanceCache = new Map<string, DirectedGraph>();

function cacheKey(graph: ProfileKnowledgeGraph): string {
  return `${graph.profileId}:${graph.generatedAt}:${graph.stats.nodeCount}:${graph.stats.edgeCount}`;
}

function instanceFor(graph: ProfileKnowledgeGraph): DirectedGraph {
  const key = cacheKey(graph);
  const hit = instanceCache.get(key);
  if (hit) return hit;
  const g = new DirectedGraph({ multi: false });
  for (const n of graph.nodes) g.addNode(n.id, { ...n });
  for (const e of graph.edges) {
    if (g.hasNode(e.source) && g.hasNode(e.target) && !g.hasEdge(e.source, e.target)) {
      g.addEdge(e.source, e.target, { relation: e.relation });
    }
  }
  if (instanceCache.size > 24) instanceCache.clear();
  instanceCache.set(key, g);
  return g;
}

export function buildProfileKnowledgeGraph(
  profile: ResumeProfile,
  profileId = 'active',
  profileName = 'Active Profile'
): ProfileKnowledgeGraph {
  const { g, seeds, companiesCount, quantifiedMetricsCount, verifiedSkillsCount, topDomains } = seedGraph(profile, profileName);

  // degree centrality normalized by max degree
  let maxDegree = 1;
  g.forEachNode((id) => {
    maxDegree = Math.max(maxDegree, g.degree(id));
  });

  const nodes: KnowledgeGraphNode[] = [];
  g.forEachNode((id) => {
    const seed = seeds.get(id)!;
    nodes.push({ ...seed, centrality: Math.round((g.degree(id) / maxDegree) * 1000) / 1000 });
  });

  const edges: KnowledgeGraphEdge[] = [];
  g.forEachEdge((_edgeKey, attrs, source, target) => {
    edges.push({ id: `e-${source}-${attrs.relation}-${target}`, source, target, relation: attrs.relation });
  });

  const nodeCount = g.order;
  const edgeCount = g.size;
  const maxDirected = nodeCount > 1 ? nodeCount * (nodeCount - 1) : 1;
  const density = edgeCount / maxDirected;
  const graphDensityPct = Math.round(density * 1000) / 10;

  return {
    profileId,
    profileName,
    engine: 'graphology-0.26',
    generatedAt: new Date().toISOString(),
    nodes,
    edges,
    stats: {
      nodeCount,
      edgeCount,
      verifiedSkillsCount,
      quantifiedMetricsCount,
      companiesCount,
      graphDensityPct,
      topDomains: topDomains.slice(0, 3),
    },
  };
}

/* ---------- O(1) query helpers ---------- */

export function queryNodeNeighborhood(
  graph: ProfileKnowledgeGraph,
  nodeId: string
): { incoming: KnowledgeGraphNode[]; outgoing: KnowledgeGraphNode[]; degree: number } {
  const g = instanceFor(graph);
  if (!g.hasNode(nodeId)) return { incoming: [], outgoing: [], degree: 0 };
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const incoming: KnowledgeGraphNode[] = [];
  const outgoing: KnowledgeGraphNode[] = [];
  g.forEachInNeighbor(nodeId, (nb) => {
    const n = byId.get(nb);
    if (n) incoming.push(n);
  });
  g.forEachOutNeighbor(nodeId, (nb) => {
    const n = byId.get(nb);
    if (n) outgoing.push(n);
  });
  return { incoming, outgoing, degree: g.degree(nodeId) };
}

export function queryJdGraphCoverage(
  profile: ResumeProfile,
  jdSkills: string[]
): {
  directMatches: Array<{ skill: string; evidence: string[]; centrality: number; roles: string[] }>;
  missingSkills: string[];
  coveragePct: number;
} {
  const graph = buildProfileKnowledgeGraph(profile);
  const g = instanceFor(graph);
  const userSkills = new Map(graph.nodes.filter((n) => n.type === 'skill').map((n) => [n.label.toLowerCase(), n]));
  const corpus = [profile.headline, profile.summary, ...(profile.experience ?? []).flatMap((e) => [e.role, ...(e.highlights ?? [])])]
    .join(' ')
    .toLowerCase();

  const directMatches: Array<{ skill: string; evidence: string[]; centrality: number; roles: string[] }> = [];
  const missingSkills: string[] = [];

  for (const jdSkill of jdSkills) {
    const needle = jdSkill.toLowerCase().trim();
    const node = userSkills.get(needle);
    if (node) {
      // traverse role-to-skill edges to find proving roles
      const roles: string[] = [];
      if (g.hasNode(node.id)) {
        g.forEachInNeighbor(node.id, (nb) => {
          if (nb.startsWith('node-role-')) {
            const roleNode = graph.nodes.find((n) => n.id === nb);
            if (roleNode) roles.push(roleNode.label);
          }
        });
      }
      const evidence = node.evidence.length > 0 ? node.evidence : collectSkillEvidence(profile, node.label);
      directMatches.push({ skill: node.label, evidence, centrality: node.centrality ?? 0, roles });
    } else if (corpus.includes(needle)) {
      directMatches.push({ skill: jdSkill, evidence: collectSkillEvidence(profile, jdSkill), centrality: 0, roles: [] });
    } else {
      missingSkills.push(jdSkill);
    }
  }

  const coveragePct = jdSkills.length > 0 ? Math.round((directMatches.length / jdSkills.length) * 100) : 0;
  return { directMatches, missingSkills, coveragePct };
}
