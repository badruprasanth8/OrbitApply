/**
 * OrbitApply built-in docs portal — compiles structured Markdown content +
 * Handlebars templates into a self-contained interactive documentation hub
 * served at GET /docs. The prompt library is generated from the SAME
 * docs/examples.json registry that drives the in-app Quick Examples strip,
 * so documentation and product can never drift apart.
 */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import Handlebars from 'handlebars';

const DOCS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs');

/* ---- minimal honest markdown subset (headings, bold, code, links, lists,
   paragraphs, fenced blocks) — input is our own trusted content only ---- */
export function renderMarkdown(md) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const inline = (s) => esc(s)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  const out = [];
  let inCode = false;
  let codeBuf = [];
  let listBuf = [];
  const flushList = () => {
    if (listBuf.length > 0) {
      out.push('<ul>' + listBuf.map((li) => `<li>${inline(li)}</li>`).join('') + '</ul>');
      listBuf = [];
    }
  };
  for (const rawLine of md.split('\n')) {
    const line = rawLine.replace(/\r$/, '');
    if (line.trimStart().startsWith('```')) {
      if (inCode) { out.push('<pre><code>' + esc(codeBuf.join('\n')) + '</code></pre>'); codeBuf = []; inCode = false; }
      else { flushList(); inCode = true; }
      continue;
    }
    if (inCode) { codeBuf.push(line); continue; }
    if (/^### /.test(line)) { flushList(); out.push('<h3>' + inline(line.slice(4)) + '</h3>'); continue; }
    if (/^## /.test(line)) { flushList(); out.push('<h3>' + inline(line.slice(3)) + '</h3>'); continue; }
    if (/^- /.test(line)) { listBuf.push(line.slice(2)); continue; }
    if (!line.trim()) { flushList(); continue; }
    flushList();
    out.push('<p>' + inline(line) + '</p>');
  }
  flushList();
  if (inCode) out.push('<pre><code>' + esc(codeBuf.join('\n')) + '</code></pre>');
  return out.join('\n');
}

/* ---- interactive diagram definitions — the machine as it actually is ---- */
export const DIAGRAMS = {
  curation: {
    title: 'Zero-Hallucination Resume Curation',
    subtitle: 'How Orbit AI edits your resume without ever inventing a fact — every mutation is gated, grounded, and reversible.',
    steps: [
      { label: 'Profile Knowledge Graph', detail: 'Your verified facts — roles, bullets, skills, metrics — are the only raw material any edit may use. Nothing outside this graph exists as far as the copilot is concerned.' },
      { label: 'Grounded @Skill Filter', detail: 'Skills like @quantify-impact constrain the model to rewording what is already true. Server-side, a digit-token gate drops any rewrite that introduces numbers absent from the source bullets.' },
      { label: 'Draft Isolation Sandbox', detail: 'Edits accumulate in an in-memory draft working copy. Your master profile in SQLite is provably untouched — the autosave chain never fires for copilot edits.' },
      { label: 'Before/After Mirror & Save', detail: 'The mirror slider shows exactly what changed at pixel level. Only an explicit click on Save to Active Profile — or Save as Tailored Copy — persists anything.' },
    ],
  },
  extension: {
    title: 'Thin Chrome Extension Fill-Broker',
    subtitle: 'The browser never submits for you — the extension fills, you review, you press the button.',
    steps: [
      { label: 'Click Job in Dashboard', detail: 'You pick a role from the curated Jobs board — grounded against your verified skills, never scraped noise. One click arms the apply workflow.' },
      { label: 'Backend Tailors PDF & Notes', detail: 'The backend renders a tailored PDF from your draft and prepares per-field answers from the knowledge graph — real facts, formatted for the portal.' },
      { label: 'Extension Injects Fields', detail: 'The thin content script injects values via the DataTransfer API — the same trusted events real typing produces — so even shadow-DOM React portals fill correctly.' },
      { label: 'Human Reviews & Submits', detail: 'Nothing auto-submits. You review every field on the real portal, fix anything odd, and press the submit button yourself. The robot types; the human decides.' },
    ],
  },
  agentforce: {
    title: '5-Stage Agentforce Pipeline',
    subtitle: 'Every Orbit AI turn passes five deterministic gates — the model is one stage of the machine, never the machine itself.',
    steps: [
      { label: 'Trust Shield', detail: 'Before any model executes, a pre-LLM classifier blocks prompt injection and career fabrication in under 10ms — and politely redirects off-topic turns back to career work. Blocked turns never touch inference at all.' },
      { label: 'Subagent Router', detail: 'The turn is classified into exactly one specialist subagent. Explicit tab choice wins; in Auto-Route mode the router decides per-turn and pivots seamlessly mid-conversation — design in one turn, job tailoring in the next.' },
      { label: 'Knowledge Graph Hydrator', detail: 'Your draft profile, verified evidence links, the matching domain role pack (hr-operations, software-engineering…) and multi-turn constraints are assembled into focused context.' },
      { label: 'LLM Reasoning', detail: 'Only the active subagent’s plain-English guardrails and its 2-4 allowed actions reach the model — at temperature 0, so even a 1.5B local model produces reliable JSON tool calls.' },
      { label: 'Hard Rule Engine', detail: 'Programmatic invariants no prompt can override: invented numbers are stripped by the digit gate, unverified employers rejected, outreach capped at 300 characters, and mutations land in draft only — never the master profile.' },
    ],
  },
  opencore: {
    title: '4-Service Open-Core & Local Model Gateway',
    subtitle: 'Free offline AI by default — cloud keys optional. Every inference returns validated structure or an honest error.',
    steps: [
      { label: 'Frontend + WASM Scorer', detail: 'The React workspace scores resumes in-process through a WASM engine — microsecond analysis, zero network. The UI never waits on a server for local truth.' },
      { label: 'Backend Config Router', detail: 'orbitapply.config.toml decides where inference goes. The router probes the active provider honestly — the UI badge reflects real connectivity, never assumed health.' },
      { label: 'Local Docker Qwen / Cloud', detail: 'qwen2.5:1.5b in Docker on :8000 handles rewriting free and offline; Azure/OpenAI keys plug into the same OpenAI-compatible interface when you want a bigger brain.' },
      { label: 'Validated JSON Patch', detail: 'Model output is parsed, count-checked, digit-gated, and dropped back to deterministic fallback when malformed. You see real inference — or an honest fallback label, never a silent fake.' },
    ],
  },
};

/* ---- the 8 product pillars — the authoritative feature specification ---- */
export const PILLARS = [
  { file: '01-onboarding-and-profiles', anchor: 'onboarding', title: 'Onboarding & Profiles', diagram: 'curation', deep: { href: '/?mode=studio', label: 'Open Profiles →' } },
  { file: '02-resume-studio-and-exports', anchor: 'studio', title: 'Resume Studio & Exports', deep: { href: '/?mode=studio', label: 'Open Studio →' } },
  { file: '03-orbit-ai-and-m365-skills', anchor: 'orbitai', title: 'Orbit AI & Skills', diagram: 'curation', deep: { href: '/?mode=orbitai', label: 'Try in Orbit AI →' } },
  { file: '04-jobs-globe-and-company-directory', anchor: 'jobs', title: 'Jobs Globe & Company Directory', deep: { href: '/?mode=market', label: 'Open Jobs →' } },
  { file: '05-chrome-extension-broker', anchor: 'extension', title: 'Chrome Extension Broker', diagram: 'extension', deep: { href: '/?mode=autopilot', label: 'Open Extension →' } },
  { file: '06-apply-workflows-otp-and-vault', anchor: 'workflows', title: 'Apply Workflows, OTP & Vault', deep: { href: '/?mode=autopilot', label: 'Open AutoPilot →' } },
  { file: '07-activity-interview-and-offer', anchor: 'interview', title: 'Activity, Interview & Offer', deep: { href: '/?mode=orbitai&cat=interview', label: 'Open Interview Prep →' } },
  { file: '08-overview-notifications-and-settings', anchor: 'settings', title: 'Overview, Notifications & Settings', diagram: 'opencore', deep: { href: '/?mode=ailab', label: 'Open Settings →' } },
  { file: '09-agentforce-subagents-and-guardrails', anchor: 'agentforce', title: 'Agentforce Subagents & Guardrails', diagram: 'agentforce', deep: { href: '/?mode=orbitai', label: 'Open Orbit AI →' } },
];

const CATEGORY_ORDER = ['design', 'content', 'profile', 'tailor', 'interview'];
const CATEGORY_TITLES = {
  design: 'Design & UI', content: 'Resume Content', profile: 'Profile & Data',
  tailor: 'Job Tailor & Cover', interview: 'Interview & Offer',
};
const CATEGORY_DIAGRAM_INTRO = {
  design: 'curation', content: 'curation', profile: 'curation', tailor: 'curation', interview: 'curation',
};

function escHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Compile the full docs page HTML. appOrigin = where deep-links should target. */
export function compileDocsPage(appOrigin) {
  const examples = JSON.parse(readFileSync(join(DOCS_DIR, 'examples.json'), 'utf8'));
  const layout = Handlebars.compile(readFileSync(join(DOCS_DIR, 'templates', 'layout.hbs'), 'utf8'));

  const sections = [];
  let html = '';
  let secNum = 0;

  // ---- pillar sections: the complete product specification ----
  for (const pillar of PILLARS) {
    secNum += 1;
    const md = readFileSync(join(DOCS_DIR, 'content', `${pillar.file}.md`), 'utf8');
    sections.push({ anchor: pillar.anchor, title: pillar.title });
    html += `<section class="doc-section" id="${pillar.anchor}">`;
    html += `<h2><span class="secnum">${String(secNum).padStart(2, '0')}</span>${escHtml(pillar.title)}</h2>`;
    html += `<div class="doc-body">${renderMarkdown(md)}</div>`;
    if (pillar.diagram) html += `<div class="diagram" data-diagram="${pillar.diagram}"></div>`;
    if (pillar.deep) html += `<div style="margin-top:14px"><a class="btn-mini primary" href="${appOrigin}${escHtml(pillar.deep.href)}" target="_blank" rel="noopener">${escHtml(pillar.deep.label)}</a></div>`;
    html += `</section>`;
  }

  // ---- workflow sections: prose + prompt library per category ----
  for (const catId of CATEGORY_ORDER) {
    secNum += 1;
    const cat = examples[catId];
    const md = readFileSync(join(DOCS_DIR, 'content', `${catId}.md`), 'utf8');
    sections.push({ anchor: catId, title: CATEGORY_TITLES[catId] });
    html += `<section class="doc-section" id="${catId}">`;
    html += `<h2><span class="secnum">${String(secNum).padStart(2, '0')}</span>${escHtml(CATEGORY_TITLES[catId])}</h2>`;
    html += `<div class="secsub">${escHtml(cat.focus)}</div>`;
    html += `<div class="doc-body">${renderMarkdown(md)}</div>`;
    html += `<h3 style="margin-top:22px">Example prompts</h3>`;
    for (const chip of cat.chips) {
      const prompt = chip.prompt || '(opens the job-description editor)';
      html += `<div class="prompt-card">`;
      html += `<span class="prompt-behavior">${chip.behavior === 'send' ? 'auto-send' : 'compose'}</span>`;
      html += `<span class="prompt-text" title="${escHtml(prompt)}">${escHtml(chip.label)}</span>`;
      if (chip.prompt) html += `<button class="btn-mini" data-copy="${escHtml(chip.prompt)}">Copy</button>`;
      html += `<a class="btn-mini primary" href="${appOrigin}/?mode=orbitai&amp;cat=${catId}${chip.prompt ? `&amp;prompt=${encodeURIComponent(chip.prompt)}` : ''}" target="_blank" rel="noopener">Try in Orbit AI →</a>`;
      html += `</div>`;
    }
    html += `</section>`;
  }

  // ---- agentforce prompt library: auto-route pivots & guardrail blocks ----
  if (examples.agentforce) {
    secNum += 1;
    sections.push({ anchor: 'agentforce-examples', title: 'Auto-Route & Guardrail Examples' });
    html += `<section class="doc-section" id="agentforce-examples">`;
    html += `<h2><span class="secnum">${String(secNum).padStart(2, '0')}</span>Auto-Route & Guardrail Examples</h2>`;
    html += `<div class="secsub">${escHtml(examples.agentforce.focus)}</div>`;
    html += `<div class="doc-body"><p>These prompts exercise the Agentforce pipeline directly — auto-route pivoting across subagents in a single turn, multi-constraint instructions, and the Trust Shield verdicts for fabrication, injection and off-topic asks. Each opens Orbit AI in <strong>Auto-Route</strong> mode.</p></div>`;
    for (const chip of examples.agentforce.chips) {
      html += `<div class="prompt-card">`;
      html += `<span class="prompt-behavior">${chip.behavior === 'send' ? 'auto-send' : 'compose'}</span>`;
      html += `<span class="prompt-text" title="${escHtml(chip.prompt)}">${escHtml(chip.label)}</span>`;
      html += `<button class="btn-mini" data-copy="${escHtml(chip.prompt)}">Copy</button>`;
      html += `<a class="btn-mini primary" href="${appOrigin}/?mode=orbitai&amp;cat=auto&amp;prompt=${encodeURIComponent(chip.prompt)}" target="_blank" rel="noopener">Try in Orbit AI →</a>`;
      html += `</div>`;
    }
    html += `</section>`;
  }

  // diagram anchors for nav — the widgets live embedded inside pillar sections
  const diagramSections = [
    { anchor: 'onboarding', title: 'Diagram: Curation', key: 'curation' },
    { anchor: 'extension', title: 'Diagram: Fill-Broker', key: 'extension' },
    { anchor: 'settings', title: 'Diagram: Open-Core', key: 'opencore' },
    { anchor: 'agentforce', title: 'Diagram: Agentforce Pipeline', key: 'agentforce' },
  ];

  const sectionsAll = sections;
  return layout({
    sections: sectionsAll,
    diagramSections,
    content: new Handlebars.SafeString(html),
    appOrigin,
    appOriginJson: JSON.stringify(appOrigin),
    diagramsJson: undefined, // diagrams injected below via placeholder replace
  }).replace('<script>window.DOCS_APP_ORIGIN', `<script>window.DOCS_DIAGRAMS = ${JSON.stringify(DIAGRAMS)};</script>\n<script>window.DOCS_APP_ORIGIN`);
}

/** Wire the docs routes onto the express app. */
export function registerDocsRoutes(app, { appOrigin }) {
  app.get('/docs', (req, res) => {
    try {
      res.type('html').send(compileDocsPage(appOrigin));
    } catch (err) {
      res.status(500).json({ ok: false, error: String(err?.message ?? err) });
    }
  });
  app.get('/docs/docs-diagram.js', (req, res) => {
    res.type('application/javascript').send(readFileSync(join(DOCS_DIR, 'docs-diagram.js'), 'utf8'));
  });
}
