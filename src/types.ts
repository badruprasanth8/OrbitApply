import type { GENERATED_TEMPLATE_IDS } from './lib/generated/templateCatalog.generated';

export type AccountProvider = 'google' | 'hotmail' | 'email' | 'linkedin';

export type WorkspaceMode = 'status' | 'studio' | 'ai-editor' | 'workflows' | 'market' | 'autopilot' | 'analytics' | 'ailab';

export interface AccountItem {
  id: string;
  provider: AccountProvider;
  label: string;
  email: string;
  url: string;
  status: 'connected' | 'needs_auth' | 'syncing';
  accentColor: string;
  partition: string;
  unreadCount: number;
  lastSyncedAt?: string;
  cloudStreamUrl?: string;
  imapHost?: string;
  notes?: string;
}

export interface ExperienceItem {
  id: string;
  role: string;
  company: string;
  duration: string;
  highlights: string[];
  /** tailoring-time include/exclude — excluded entries stay in the profile but never render */
  excluded?: boolean;
  /** indices into highlights that are excluded from rendering */
  excludedHighlights?: number[];
}

export type ResumeTemplateId = (typeof GENERATED_TEMPLATE_IDS)[number];
export type ResumeTemplateCategory = 'Simple' | 'Modern' | 'Creative' | 'Executive' | 'Technical' | 'International';

export type ResumeSectionKey = 'summary' | 'experience' | 'skills' | 'projects' | 'education' | 'certificates' | 'languages' | 'awards' | 'interests' | 'courses' | 'publications' | 'references' | 'custom';

export interface ExtraResumeSection {
  id: string;
  key: ResumeSectionKey;
  title: string;
  items: Array<{ id: string; heading: string; subheading: string; date: string; description: string }>;
}

/** Exact parametric rendering tokens carried by template presets. These are
 * renderer inputs (never copied HTML/CSS/assets) that let one shared engine
 * reproduce measured catalog layouts faithfully. */
export interface ResumeStyleTokens {
  pageBg?: string;
  bodyText?: string;
  mutedText?: string;
  headerBg?: string;
  headerText?: string;
  headerSubtext?: string;
  headerAlign?: 'left' | 'center';
  headerPhotoPosition?: 'left' | 'right' | 'center';
  contactOrder?: Array<'email' | 'phone' | 'location' | 'linkedin' | 'github' | 'web'>;
  contactArrangement?: 'wrap' | 'grid' | 'column';
  contactDisplay?: 'icon' | 'bullet' | 'verticalBar' | 'none';
  accentuateName?: boolean;
  photoSizeMm?: number;
  mixSequence?: Array<{ type: 'full'; section: string } | { type: 'columns'; left: string[]; right: string[] }>;
  mergeProfileWithHeader?: boolean;
  photoPositionInColumn?: 'left' | 'center' | 'right';
  photoShape?: 'circle' | 'rounded' | 'square' | 'portrait';
  decorativeBorder?: 'none' | 'neon-frame' | 'vivid-frame' | 'botanical-left' | 'botanical-corners' | 'botanical-full' | 'simple-frame';
  headerShowRule?: boolean;
  jobTitlePosition?: 'below' | 'sameLine';
  jobTitleStyle?: 'normal' | 'italic';
  nameFontFamily?: string;
  nameFontPt?: number;
  jobTitleFontPt?: number;
  sectionHeadingFontPt?: number;
  entryTitleFontPt?: number;
  headingAlign?: 'left' | 'center';
  headingVariant?: 'line' | 'thinLine' | 'underline' | 'topBottomLine' | 'thickShortUnderline' | 'zigZagLine' | 'simple' | 'box';
  headingBoxBg?: string;
  headingBoxText?: string;
  sidebarHeadingBoxBg?: string;
  sidebarHeadingBoxText?: string;
  entryBodyIndentMm?: number;
  entrySubtitleStyle?: 'normal' | 'italic' | 'bold';
  entryDisplayMode?: 'dateLocationRight' | 'dateLocationLeft' | 'dateLocationBelow' | 'dateContentLocation' | 'fullWidth';
  jobTitleBeforeEmployer?: boolean;
  skillGridColumns?: 2 | 3;
  skillBubbleStyle?: 'soft' | 'solid';
  languageDisplayMode?: 'grid' | 'level' | 'text';
  languageGridColumns?: number;
  languageSubinfoSeparator?: 'dash' | 'colon' | 'bracket';
  certificateSubinfoSeparator?: 'dash' | 'colon' | 'bracket';
  interestSubinfoSeparator?: 'dash' | 'colon' | 'bracket';
  certificateDisplayMode?: 'grid' | 'text';
  certificateGridColumns?: number;
  interestDisplayMode?: 'grid' | 'text';
  interestGridColumns?: number;
  interestTextSeparator?: string;
  railSections?: string[];
  mainSections?: string[];
}

export interface ResumeDesignConfig {
  templateId: ResumeTemplateId;
  columns: 'one' | 'two' | 'mix';
  headerPosition: 'top' | 'left' | 'right';
  leftColumnPct: number;
  baseFontPt: number;
  nameOffsetPt: number;
  headingOffsetPt: number;
  lineHeight: number;
  marginXMm: number;
  marginYMm: number;
  fontFamily: string;
  accentColor: string;
  headingIconStyle: 'none' | 'outline' | 'filled';
  headingUppercase: boolean;
  sectionOrder: ResumeSectionKey[];
  headingFontFamily?: string;
  colorMode?: 'accent' | 'banner' | 'soft-tint';
  paperTint?: 'pure-white' | 'warm-ivory';
  headingStyle?: 'underline' | 'left-bar' | 'pill' | 'double-rule' | 'minimal' | 'boxed' | 'thick-rule' | 'dotted' | 'none' | 'centered-rules';
  skillStyle?: 'soft-pills' | 'outline-tags' | 'inline-dots' | 'compact-list' | 'grid' | 'bars' | 'dots';
  bulletStyle?: 'disc' | 'timeline' | 'dash' | 'none';
  datePosition?: 'right' | 'below' | 'left-gutter';
  /** decorative accent strip along a page edge, inside the margin zone */
  edgeBand?: 'none' | 'left' | 'right';
  sidebarSide?: 'left' | 'right';
  hiddenSections?: ResumeSectionKey[];
  /** Where a profile headshot renders: circular in the matte sidebar, rounded-square flush-right in the header, or never (ATS-pure). */
  photoLayout?: 'sidebar-circle' | 'header-right' | 'none';
  /** extended parametric keys — round-tripped verbatim through the design object */
  pageFormat?: 'A4' | 'Letter';
  spacingFactor?: number;
  accentTargets?: { bullets?: boolean; headings?: boolean; dates?: boolean; entryTitle?: boolean; name?: boolean };
  photoSize?: 'small' | 'medium' | 'large';
  photoGrayscale?: boolean;
  footer?: { show?: boolean; pageNumbers?: boolean; text?: string; includeName?: boolean };
  pageBreakBefore?: string[];
  /** Sanzo Wada harmonic palette override — five-role color system applied in
      one click; round-trips verbatim like accentTargets/footer and wins over
      the derived single-accent colors in the customization bridge. */
  paletteColors?: { primary?: string; accent?: string; sidebarBg?: string; sidebarText?: string; tintedBg?: string };
  styleTokens?: ResumeStyleTokens;
}

export interface ResumeProfile {
  fullName: string;
  headline: string;
  email: string;
  phone: string;
  location: string;
  linkedInUrl: string;
  portfolioUrl: string;
  targetRoles: string[];
  preferredLocations: string[];
  workMode: 'remote' | 'hybrid' | 'onsite' | 'any';
  /** multi-select work-mode combinations from the location workflow */
  workModes?: string[];
  minSalary: number;
  /** screening-question answers recruiters ask — grounding the inbound reply drafter */
  noticePeriod?: string;
  workAuthorization?: string;
  /** locale preferences — drive salary formatting/parsing and (future) UI language */
  country?: string;
  currency?: string;
  language?: string;
  yearsExperience: number;
  summary: string;
  skills: string[];
  experience: ExperienceItem[];
  education: string;
  rawResumeText?: string;
  githubUrl?: string;
  /** base64 data-URL or local file path of the candidate headshot. */
  photoUrl?: string;
  /** false hides the photo everywhere (strict US ATS mode) without deleting it. */
  showPhoto?: boolean;
  extraSections?: ExtraResumeSection[];
  design?: ResumeDesignConfig;
  approved: boolean;
  /** set when this profile is a per-job tailored variant — scan scores
   *  against it measure overlap with injected keywords, not base evidence (#395) */
  tailoredFor?: { company: string; title: string; at: string };
  approvedAt?: string;
}

export interface ResumeAnalysis {
  overallScore: number;
  atsScore: number;
  impactScore: number;
  keywordScore: number;
  structureScore: number;
  wordCount: number;
  metricCount: number;
  actionVerbCount: number;
  engine: 'wasm' | 'js-fallback';
  computeTimeUs: number;
  strengths: string[];
  improvements: string[];
  readyToScan: boolean;
}

export interface JobListing {
  id: string;
  title: string;
  company: string;
  location: string;
  remote: boolean;
  salaryMin?: number;
  salaryMax?: number;
  salaryCurrency?: string;
  salaryLabel: string;
  salaryEstimated?: boolean;
  estimatedSalaryMin?: number;
  estimatedSalaryMax?: number;
  source: 'Remotive' | 'Arbeitnow' | 'Jobicy' | 'Adzuna' | 'LinkedIn Index' | 'Direct ATS';
  dataOrigin: 'live-api' | 'market-index';
  url: string;
  postedAt: string;
  /** adapter provenance — 'adapter' means the date is real; absent/unknown means inferred */
  postedAtSource?: string;
  description: string;
  requiredSkills: string[];
  matchScore: number;
  matchedSkills: string[];
  missingSkills: string[];
  /** employer segmentation metadata (company-careers rows): tier 1-5 and
   * market domains — the scan can target segments and the ui groups by them */
  companyTier?: number;
  companyDomains?: string[];
  /** employer web domain — drives the favicon rendered beside the company name */
  companySite?: string;
  status: 'new' | 'saved' | 'queued' | 'applying' | 'applied' | 'skipped' | 'failed';
  tailoredCoverNote?: string;
}

export interface ApplicationRecord {
  id: string;
  jobId: string;
  jobTitle: string;
  company: string;
  source: string;
  applyUrl: string;
  matchScore: number;
  accountId: string;
  accountLabel: string;
  mode: 'auto' | 'manual' | 'desktop-assisted';
  status: 'opened' | 'submitted' | 'queued' | 'failed';
  appliedAt: string;
  confirmationCode: string;
  tailoredCoverNote: string;
}

export type ScannerStage = 'profile' | 'scanning' | 'results' | 'auto-applying';

// ——— volume-search entities (inspired by real 10k-application journeys) ———
// the highest-conversion channel in high-volume searches is warm/cold outreach,
// and it lives or dies on follow-up discipline — which no tracker on the market
// handles. These entities persist through the generic /api/state sync.

export type OutreachChannel = 'cold-email' | 'linkedin-dm' | 'loom' | 'referral' | 'other';
export type OutreachStatus = 'sent' | 'followed-up' | 'replied' | 'converted' | 'dead';

export interface OutreachContact {
  id: string;
  name: string;
  role: string;
  company: string;
  channel: OutreachChannel;
  contactInfo: string;
  sentAt: string;
  followUpAt: string;
  status: OutreachStatus;
  notes: string;
  applicationId?: string;
}

export type InterviewRoundType = 'phone-screen' | 'dsa' | 'system-design' | 'hiring-manager' | 'culture' | 'take-home' | 'other';

export interface InterviewFeedback {
  id: string;
  applicationId: string;
  company: string;
  round: number;
  roundType: InterviewRoundType;
  outcome: 'passed' | 'failed' | 'pending';
  notes: string;
  createdAt: string;
}

export interface NamedProfile {
  id: string;
  tabName: string;
  color: string;
  profile: ResumeProfile;
}

export interface AutoApplyConfig {
  minMatchScore: number;
  maxApplications: number;
  remoteOnly: boolean;
  autoTailorNote: boolean;
  accountId: string;
  executionMode: 'smart-auto' | 'stagehand-live' | 'desktop-assisted' | 'dry-run';
  delayMs: number;
  parallelJobs: number;
  emailOtpGuard: boolean;
}

export interface SystemResources {
  cpu: { model: string; cores: number; speedMhz: number };
  ram: { totalGb: number; freeGb: number; usedGb: number };
  platform: string;
  arch: string;
  recommendation: {
    stagehandBrowser: { recommended: number; maxSafe: number; coresPerWorker: number; ramPerWorkerGb: number };
    durableApi: { recommended: number; maxSafe: number; coresPerWorker: number; ramPerWorkerGb: number };
    recommended: number;
    maxSafe: number;
    tier: 'Eco' | 'Balanced' | 'Turbo' | 'Hyper';
    rationale: string;
  };
  buildpack: { bundler: string; transpiler: string; css: string };
  sdks: { stagehand: string; dbos: string };
  dbos: {
    sdkVersion: string;
    mode: 'dbos-postgres' | 'dbos-local-checkpoint';
    counts: { total: number; running: number; awaitingOtp: number; completed: number; failed: number };
  };
  stagehand: {
    sdkVersion: string;
    liveBrowserReady: boolean;
    envMode: string;
    keys: { openai: boolean; anthropic: boolean; google: boolean; browserbase: boolean };
  };
  accelerators?: {
    npuDetected: boolean;
    npuName: string;
    gpuName: string;
    onnxRuntime: string;
    recommendedHfDevice: 'dml' | 'webgpu' | 'cpu';
    recommendedModel: string;
  };
  stagehandStatus?: {
    state: string;
    activePortal: string | null;
    activeJob: string | null;
    lastAction: string;
    updatedAt: string;
    totalRuns: number;
    totalOtpVerified: number;
  };
}

export interface DurableWorkflowRecord {
  workflowId: string;
  jobId: string;
  jobTitle: string;
  company: string;
  matchScore: number;
  accountId: string;
  accountLabel: string;
  mode: string;
  status: 'running' | 'awaiting_email_otp' | 'completed' | 'failed';
  steps: Array<{ name: string; completedAt: string; output: unknown }>;
  otpChallenge: {
    provider: string;
    targetEmail: string;
    hint: string;
    demoCode: string;
  } | null;
  otpState?: {
    status: 'WAITING_FOR_OTP' | 'OTP_INVALID';
    companyName: string;
    portalFamily: string;
    maskedEmail: string;
    expiresAt: number;
    resendCount: number;
    invalidReason: string | null;
  } | null;
  tailoredCoverNote?: string;
  applicationId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WorkerLaneState {
  laneId: number;
  jobId: string | null;
  jobTitle: string;
  company: string;
  matchScore: number;
  step: string;
  status: 'idle' | 'running' | 'awaiting_email_otp' | 'submitted' | 'failed';
  workflowId?: string;
}

export interface MarketInsights {
  totalScanned: number;
  liveApiCount: number;
  avgMatchScore: number;
  remoteSharePct: number;
  medianSalary: number;
  medianEstimated?: boolean;
  topRequestedSkills: Array<{ skill: string; count: number; hasSkill: boolean }>;
  sourcesScanned: Array<{ name: string; count: number; status: 'live' | 'fallback' }>;
}

export interface OrbitDesktopBridge {
  isDesktop: boolean;
  platform: string;
  openExternal: (url: string) => Promise<void>;
  clearPartition: (partition: string) => Promise<boolean>;
  getAppInfo: () => Promise<{ version: string; electron: string; chrome: string }>;
}

declare global {
  interface Window {
    orbitDesktop?: OrbitDesktopBridge;
  }
}
export type KnowledgeGraphNodeType =
  | 'candidate' | 'role' | 'company' | 'skill' | 'metric' | 'project' | 'education' | 'target_role' | 'domain';

export interface KnowledgeGraphNode {
  id: string;
  type: KnowledgeGraphNodeType;
  label: string;
  weight: number;
  evidence: string[];
  verified: boolean;
  centrality?: number;
}

export interface KnowledgeGraphEdge {
  id: string;
  source: string;
  target: string;
  relation: 'WORKED_AT' | 'DELIVERED_METRIC' | 'PROVEN_SKILL' | 'TARGETING' | 'EDUCATED_AT' | 'BUILT_PROJECT' | 'IN_DOMAIN';
}

export interface ProfileKnowledgeGraph {
  profileId: string;
  engine?: string;
  profileName: string;
  generatedAt: string;
  nodes: KnowledgeGraphNode[];
  edges: KnowledgeGraphEdge[];
  stats: {
    nodeCount: number;
    edgeCount: number;
    verifiedSkillsCount: number;
    quantifiedMetricsCount: number;
    companiesCount: number;
    graphDensityPct: number;
    topDomains: string[];
  };
}

export type JdPortalType = 'Workday' | 'ServiceNow' | 'Taleo' | 'Greenhouse' | 'Lever' | 'LinkedIn' | 'Ashby' | 'iCIMS' | 'Custom ATS' | 'Direct ATS';

export interface JdAnalysisResult {
  title: string;
  company: string;
  portalType: JdPortalType;
  location: string;
  workMode: 'remote' | 'hybrid' | 'onsite' | 'any';
  salaryLabel: string;
  salaryEstimated?: boolean;
  estimatedSalaryMin?: number;
  estimatedSalaryMax?: number;
  seniority: string;
  mustHaveSkills: string[];
  niceToHaveSkills: string[];
  atsKeywords: string[];
  keyResponsibilities: string[];
  matchScoreBefore: number;
  matchedGraphSkills: Array<{ skill: string; evidence: string[] }>;
  missingSkills: string[];
  portalDifficulty: 'Easy Apply' | 'Standard ATS' | 'Standard ATS + Email OTP' | 'Multi-Step + Email OTP';
  actionableInsights: string[];
}

export interface CuratedResumeResult {
  curatedProfile: ResumeProfile;
  matchBefore: number;
  matchAfter: number;
  atsGainPct: number;
  matchedKeywordsUsed: string[];
  unverifiedGaps: string[];
  changesLog: Array<{ section: string; before: string; after: string; reason: string }>;
  tailoredCoverNote: string;
}

export type GuidedWorkflowId = 'analyze-jd' | 'curate-resume' | 'market-scan' | 'full-autopilot';
