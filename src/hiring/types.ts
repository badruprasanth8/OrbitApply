export type HiringPage = 'home' | 'projects' | 'jds' | 'people' | 'matches' | 'cockpit' | 'vendors' | 'audit' | 'settings';

export interface HiringRecord {
  id: string;
  name: string;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Client extends HiringRecord {}

export interface Project extends HiringRecord {
  clientId: string;
  status: 'active' | 'on_hold' | 'closed';
  location: string | null;
}

export interface Team extends HiringRecord {
  projectId: string;
  leadName: string | null;
}

export interface Vendor extends HiringRecord {
  contactName: string | null;
  contactEmail: string | null;
  submissionCount?: number;
  ownerCount?: number;
}

export interface Requirement {
  skill: string;
  level: 'must' | 'nice';
  aliases?: string[];
}

export interface Gates {
  maxRate?: { amount: number; currency: string; period: 'hour' | 'day' | 'month' | 'year' };
  workAuthorization?: string[];
  locations?: string[];
  availableBy?: string;
}

export interface Requisition {
  id: string;
  projectId: string;
  teamId: string | null;
  title: string;
  jdText: string;
  openings: number;
  status: 'draft' | 'open' | 'on_hold' | 'filled' | 'closed';
  requirements: Requirement[];
  gates: Gates;
  revision: number;
  projectName?: string;
  clientName?: string;
  teamName?: string | null;
  submissionCount?: number;
  matchesFresh?: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface Submission {
  id: string;
  candidateId: string;
  requisitionId: string;
  vendorId: string | null;
  rateAmount: number | null;
  rateCurrency: string | null;
  ratePeriod: string | null;
  stage: 'received' | 'shortlisted' | 'interview' | 'offer' | 'placed' | 'rejected' | 'withdrawn';
  isOwner: number | boolean;
  ownerReason?: string | null;
  requisitionTitle?: string;
  projectName?: string;
  vendorName?: string | null;
}

export interface ResumeDocument {
  id: string;
  fileName: string;
  fileType: string;
  text: string;
  injectionMarkers: string[];
  reviewReason: string | null;
  reviewCandidateId: string | null;
  createdAt: string;
  expiresAt?: string | null;
}

export interface Candidate {
  id: string;
  displayName: string;
  email: string | null;
  phoneKey?: string | null;
  nameKey?: string;
  facts: { location?: string | null; workAuthorization?: string | null; availableFrom?: string | null };
  documents?: ResumeDocument[];
  submissions?: Submission[];
  documentCount?: number;
  hasInjectionMarkers?: boolean;
  pendingDuplicate?: boolean;
  latestUploadAt?: string | null;
  hasActiveDocuments?: boolean;
}

export interface Evidence {
  line: number;
  quote: string;
  term: string;
}

export interface MatchItem {
  skill: string;
  level: 'must' | 'nice';
  found: boolean;
  evidence: Evidence[];
}

export interface HiringMatch {
  candidateId: string;
  displayName: string;
  email: string | null;
  score: number;
  gateStatus: 'pass' | 'unknown' | 'fail';
  gates: Array<{ gate: string; status: 'pass' | 'unknown' | 'fail'; detail: string }>;
  items: MatchItem[];
  notFound: string[];
  documentId: string;
  stale: boolean;
  submission?: { id: string; vendorName: string | null; stage: Submission['stage']; isOwner: boolean };
}

export interface HiringAudit {
  seq: number;
  at: string;
  action: string;
  entityType: string;
  entityId: string;
  detail: Record<string, unknown>;
}

export interface HiringStatus {
  ok: boolean;
  available: boolean;
  reason?: string;
  dbPath?: string;
  schemaVersion?: number;
}

export interface HiringList<T> {
  ok: boolean;
  items: T[];
  nextCursor: string | null;
}

export interface MatchExplanation {
  source: 'llm' | 'rules';
  summary: string;
  strengths: { skill: string; evidence: string | null }[];
  gaps: string[];
  gateStatus: string;
  read?: string;
  llmError?: string;
}

export interface RequisitionAnalytics {
  requisitionId: string;
  title: string;
  stale?: boolean;
  totals: {
    candidatesMatched: number;
    activeSubmissions: number;
    avgScore: number;
    topScore: number;
    gateCounts: { pass: number; unknown: number; fail: number };
  };
  scoreDistribution: Array<{ range: string; min: number; max: number; count: number }>;
  requirementCoverage: Array<{ skill: string; level: 'must' | 'nice'; candidates: number; percent: number }>;
  funnel: Array<{ stage: string; count: number }>;
  vendors: Array<{ vendorId: string; name: string; submissions: number; avgScore: number | null; bestScore: number | null }>;
  weeklySubmissions: Array<{ week: string; count: number }>;
}

export interface PoolNarrative {
  source: 'llm' | 'rules';
  summary: string;
  llmError?: string;
}
