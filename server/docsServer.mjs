/**
 * resume-scan built-in docs portal — compiles structured Markdown content +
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
    if (/^### /.test(line)) { flushList(); out.push('<h4>' + inline(line.slice(4)) + '</h4>'); continue; }
    if (/^## /.test(line)) { flushList(); out.push('<h3>' + inline(line.slice(3)) + '</h3>'); continue; }
    // single-# headings must render as headings — leaking the raw '#' into
    // user-facing copy was the visible parser bug
    if (/^# /.test(line)) { flushList(); out.push('<h3 class="md-h1">' + inline(line.slice(2)) + '</h3>'); continue; }
    // blockquotes render as callout boxes — > **Note:** … / > **Warning:** …
    if (/^> ?/.test(line)) {
      flushList();
      const body = line.replace(/^> ?/, '');
      const kind = /warning|caution/i.test(body) ? 'warn' : /tip/i.test(body) ? 'tip' : 'note';
      out.push(`<div class="callout callout-${kind}">${inline(body)}</div>`);
      continue;
    }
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
    subtitle: 'How AI Editor edits your resume without ever inventing a fact — every mutation is gated, grounded, and reversible.',
    steps: [
      { label: 'Profile Knowledge Graph', detail: 'Your verified facts — roles, bullets, skills, metrics — are the only raw material any edit may use. Nothing outside this graph exists as far as the AI editor is concerned.' },
      { label: 'Grounded @Skill Filter', detail: 'Skills like @quantify-impact constrain the model to rewording what is already true. Server-side, a digit-token gate drops any rewrite that introduces numbers absent from the source bullets.' },
      { label: 'Draft Isolation Sandbox', detail: 'Edits accumulate in an in-memory draft working copy. Your master profile in SQLite is provably untouched — the autosave chain never fires for AI editor edits.' },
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
  pipeline: {
    title: 'The 5-Stage Guardrail Pipeline',
    subtitle: 'Every AI Editor turn passes five deterministic gates — the model is one stage of the machine, never the machine itself.',
    steps: [
      { label: 'Trust Shield', detail: 'Before any model executes, a pre-LLM classifier blocks prompt injection and career fabrication in under 10ms — and politely redirects off-topic turns back to career work. Blocked turns never touch inference at all.' },
      { label: 'Subagent Router', detail: 'The turn is classified into exactly one specialist subagent. Explicit mode choice wins; in Auto-Route mode the router decides per-turn and pivots seamlessly mid-conversation — design in one turn, job tailoring in the next.' },
      { label: 'Knowledge Graph Hydrator', detail: 'Your draft profile, verified evidence links, the matching domain role pack (hr-operations, software-engineering…) and multi-turn constraints are assembled into focused context.' },
      { label: 'Model Gateway', detail: 'Only the active subagent’s plain-English guardrails and its 2-4 allowed actions reach the model — local Docker qwen or your cloud key, at temperature 0 for reliable JSON tool calls.' },
      { label: 'Hard Rule Engine', detail: 'Programmatic invariants no prompt can override: invented numbers are stripped by the digit gate, unverified employers rejected, outreach capped at 300 characters, and mutations land in draft only — never the master profile.' },
    ],
  },
  opencore: {
    title: '4-Module Open-Core & Local Model Gateway',
    subtitle: 'Free offline AI by default — cloud keys optional. Every inference returns validated structure or an honest error.',
    steps: [
      { label: 'Frontend + WASM Scorer', detail: 'The React workspace scores resumes in-process through a WASM engine — microsecond analysis, zero network. The UI never waits on a server for local truth.' },
      { label: 'Backend Config Router', detail: 'resume-scan.config.toml decides where inference goes. The router probes the active provider honestly — the UI badge reflects real connectivity, never assumed health.' },
      { label: 'Local Docker Qwen / Cloud', detail: 'qwen2.5:1.5b in Docker on :8000 handles rewriting free and offline; OpenAI, Azure or Anthropic keys plug into the same OpenAI-compatible interface when you want a bigger brain.' },
      { label: 'Validated JSON Patch', detail: 'Model output is parsed, count-checked, digit-gated, and dropped back to deterministic fallback when malformed. You see real inference — or an honest fallback label, never a silent fake.' },
    ],
  },
};

/* ---- module-segregated manual: 4 modules, 6 core guides ---- */
const MODULES = [
  {
    group: 'Getting Started',
    docs: [
      { file: '01-first-time-setup', anchor: 'setup', title: 'First-Time Setup', sub: 'Install, import your resume, pair the extension, connect AI', deep: { href: '/?mode=studio', label: 'Open the App →' } },
    ],
  },
  {
    group: 'System Architecture',
    docs: [
      { file: '02-system-architecture', anchor: 'architecture', title: 'Architecture & Extensions', sub: 'The 4 modules, and how to extend every one of them', diagram: 'pipeline', deep: { href: '/?mode=ailab', label: 'Open Settings →' } },
    ],
  },
  {
    group: 'Core Modules',
    docs: [
      { file: '03-profiles-and-resume-studio', anchor: 'studio', title: 'Profiles & Resume Studio', sub: 'Master profile, evidence cards, 24 templates, exports', diagram: 'curation', deep: { href: '/?mode=studio', label: 'Open Studio →' } },
      { file: '04-ai-editor-subagents-and-skills', anchor: 'ai-editor', aliases: ['orbitai'], title: 'AI Editor — Subagents & Skills', sub: 'Auto-Route, insight cards, guardrails, @skills, voice', deep: { href: '/?mode=ai-editor', label: 'Try in AI Editor →' } },
      { file: '05-jobs-directory-and-extension-fill', anchor: 'jobs', title: 'Jobs Directory & Extension Fill', sub: '3D region map, 1,000+ companies, human-confirmed fill', diagram: 'extension', deep: { href: '/?mode=market', label: 'Open Jobs →' } },
      { file: '06-activity-vault-and-settings', anchor: 'settings', title: 'Activity, Vault & Settings', sub: 'Timeline, follow-ups, AES-256 vault, purge controls', diagram: 'opencore', deep: { href: '/?mode=ailab', label: 'Open Settings →' } },
      { file: '07-system-tray-control-center', anchor: 'tray', title: 'System Tray Control Center', sub: 'One-click service control, live logs, launch at login — zero terminal', deep: { href: '/?mode=ailab', label: 'Open Settings →' } },
    ],
  },
];

const CATEGORY_ORDER = ['design', 'content', 'profile', 'tailor', 'interview'];
const CATEGORY_TITLES = {
  design: 'Design & UI', content: 'Resume Content', profile: 'Profile & Data',
  tailor: 'Job Tailor & Cover', interview: 'Interview & Offer',
};

function escHtml(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function compileDocsPage(appOrigin) {
  const examples = JSON.parse(readFileSync(join(DOCS_DIR, 'examples.json'), 'utf8'));
  const layout = Handlebars.compile(readFileSync(join(DOCS_DIR, 'templates', 'layout.hbs'), 'utf8'));

  const navGroups = [];
  let html = '';
  let secNum = 0;

  // ---- modules 1-3: the product manual ----
  for (const mod of MODULES) {
    const navItems = [];
    for (const doc of mod.docs) {
      secNum += 1;
      const md = readFileSync(join(DOCS_DIR, 'content', `${doc.file}.md`), 'utf8');
      navItems.push({ anchor: doc.anchor, title: doc.title });
      html += `<section class="doc-section" id="${doc.anchor}">`;
      for (const alias of doc.aliases ?? []) html += `<span id="${escHtml(alias)}"></span>`;
      html += `<div class="modcrumb">${escHtml(mod.group)}</div>`;
      html += `<h2><span class="secnum">${String(secNum).padStart(2, '0')}</span>${escHtml(doc.title)}</h2>`;
      html += `<div class="secsub">${escHtml(doc.sub)}</div>`;
      html += `<div class="doc-body">${renderMarkdown(md)}</div>`;
      if (doc.diagram) html += `<div class="diagram" data-diagram="${doc.diagram}"></div>`;
      if (doc.deep) html += `<div style="margin-top:14px"><a class="btn-mini primary" href="${appOrigin}${escHtml(doc.deep.href)}" target="_blank" rel="noopener">${escHtml(doc.deep.label)}</a></div>`;
      html += `</section>`;
    }
    navGroups.push({ group: mod.group, items: navItems });
  }

  // ---- module 4: interactive workflow diagrams + prompt library ----
  const libItems = [];
  for (const catId of CATEGORY_ORDER) {
    const cat = examples[catId];
    if (!cat) continue;
    secNum += 1;
    const anchor = `prompts-${catId}`;
    libItems.push({ anchor, title: CATEGORY_TITLES[catId] });
    html += `<section class="doc-section" id="${anchor}">`;
    html += `<div class="modcrumb">Prompt Library</div>`;
    html += `<h2><span class="secnum">${String(secNum).padStart(2, '0')}</span>${escHtml(CATEGORY_TITLES[catId])} — Example Prompts</h2>`;
    html += `<div class="secsub">${escHtml(cat.focus)}</div>`;
    for (const chip of cat.chips) {
      const prompt = chip.prompt || '';
      html += `<div class="prompt-card">`;
      html += `<span class="prompt-behavior">${chip.behavior === 'send' ? 'auto-send' : 'compose'}</span>`;
      html += `<span class="prompt-text" title="${escHtml(prompt)}">${escHtml(chip.label)}</span>`;
      if (chip.prompt) html += `<button class="btn-mini" data-copy="${escHtml(chip.prompt)}">Copy</button>`;
      html += `<a class="btn-mini primary" href="${appOrigin}/?mode=ai-editor&amp;cat=${catId}${chip.prompt ? `&amp;prompt=${encodeURIComponent(chip.prompt)}` : ''}" target="_blank" rel="noopener">Try in AI Editor →</a>`;
      html += `</div>`;
    }
    html += `</section>`;
  }

  // guardrail examples — auto-route pivots, multi-constraint turns, shield verdicts
  if (examples.guardrails) {
    secNum += 1;
    libItems.push({ anchor: 'prompts-guardrails', title: 'Auto-Route & Guardrails' });
    html += `<section class="doc-section" id="prompts-guardrails">`;
    html += `<div class="modcrumb">Prompt Library</div>`;
    html += `<h2><span class="secnum">${String(secNum).padStart(2, '0')}</span>Auto-Route &amp; Guardrail Examples</h2>`;
    html += `<div class="secsub">${escHtml(examples.guardrails.focus)}</div>`;
    html += `<div class="doc-body"><p>These prompts exercise the guardrail pipeline directly — auto-route pivoting across subagents in a single turn, multi-constraint instructions, and the Trust Shield verdicts for fabrication, injection and off-topic asks. Each opens AI Editor in <strong>Auto-Route</strong> mode.</p></div>`;
    for (const chip of examples.guardrails.chips) {
      html += `<div class="prompt-card">`;
      html += `<span class="prompt-behavior">${chip.behavior === 'send' ? 'auto-send' : 'compose'}</span>`;
      html += `<span class="prompt-text" title="${escHtml(chip.prompt)}">${escHtml(chip.label)}</span>`;
      html += `<button class="btn-mini" data-copy="${escHtml(chip.prompt)}">Copy</button>`;
      html += `<a class="btn-mini primary" href="${appOrigin}/?mode=ai-editor&amp;cat=auto&amp;prompt=${encodeURIComponent(chip.prompt)}" target="_blank" rel="noopener">Try in AI Editor →</a>`;
      html += `</div>`;
    }
    html += `</section>`;
  }
  navGroups.push({ group: 'Diagrams & Prompt Library', items: libItems });

  return layout({
    navGroups,
    content: new Handlebars.SafeString(html),
    appOrigin,
    appOriginJson: JSON.stringify(appOrigin),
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
