/**
 * Render validation for the reusable template catalog.
 *
 * Loads every templates/*.json preset into the same self-laying-out renderer
 * used by preview/print/PDF, executes its measurement packer in Chromium, and
 * fails on structural defects: packer timeouts, zero/blank pages, pages beyond
 * the expected physical count, horizontal overflow, or missing sidebar
 * continuation content. Screenshots are optional and always outside git.
 *
 * Usage:
 *   node scripts/validate-template-renders.mjs
 *   node scripts/validate-template-renders.mjs --shots /tmp/orbit-template-shots
 */
import { chromium } from 'playwright-core';
import { readFileSync, mkdirSync, existsSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSheetDocumentHtml } from '../shared/resumeSheet.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const shotsIndex = process.argv.indexOf('--shots');
const SHOTS = shotsIndex !== -1 ? process.argv[shotsIndex + 1] : null;
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

const CHROME_CANDIDATES = [
  process.env.ORBIT_CHROME,
  process.env.CHROME_PATH,
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/home/ubuntu/.local/bin/google-chrome',
  'C:\\Users\\Badru\\AppData\\Local\\ms-playwright\\chromium-1228\\chrome-win64\\chrome.exe',
].filter(Boolean);
const executablePath = CHROME_CANDIDATES.find((p) => existsSync(p));

const baseProfile = {
  fullName: 'Maya Chen',
  headline: 'Senior Product Engineer',
  email: 'maya.chen@example.com',
  phone: '+1 555 0142',
  location: 'Tokyo / Remote',
  linkedInUrl: 'linkedin.com/in/mayachen',
  githubUrl: 'github.com/mayachen',
  portfolioUrl: 'mayachen.dev',
  showPhoto: true,
  photoUrl: 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="%23D8C9B8"/><circle cx="60" cy="44" r="22" fill="%2354636F"/><path d="M22 112c7-27 24-39 38-39s31 12 38 39" fill="%2354636F"/></svg>',
  summary: 'Product-minded engineer with nine years building resilient design systems, measurable onboarding flows, and local-first collaboration tools across distributed teams.',
  experience: [
    { id: 'e1', role: 'Senior Product Engineer', company: 'Northwind Systems', duration: '2021 — Present', highlights: [
      'Led migration of a multi-page document editor to a measured layout engine, reducing export defects by 43%.',
      'Built accessible template controls used by 40,000 monthly users while preserving deterministic print output.',
      'Partnered with design and data teams to ship an experiment platform across five product surfaces.',
    ] },
    { id: 'e2', role: 'Frontend Engineer', company: 'Kitsune Labs', duration: '2018 — 2021', highlights: [
      'Created a localization-ready component system covering Japanese, Arabic, German, and Tamil content.',
      'Improved PDF generation reliability through browser isolation, network controls, and visual regression checks.',
    ] },
  ],
  skills: ['TypeScript', 'React', 'Node.js', 'Design Systems', 'Accessibility', 'Print CSS', 'Playwright', 'Localization'],
  education: 'B.S. Computer Science, University of Washington, 2014 — 2018',
  extraSections: [],
  approved: false,
};

const denseProfile = {
  ...baseProfile,
  summary: `${baseProfile.summary} Repeated depth sentence for pagination stress, layout measurement, and continuation behavior across independent columns.`,
  experience: Array.from({ length: 7 }, (_, i) => ({
    id: `dense-${i}`,
    role: `Senior Systems Role ${i + 1}`,
    company: `Distributed Infrastructure Company ${i + 1}`,
    duration: '2016 — Present',
    highlights: Array.from({ length: 4 }, (__, j) => `Architected measurable platform initiative ${j + 1} spanning reliability, accessibility, design quality, and operational cost controls.`),
  })),
  skills: Array.from({ length: 140 }, (_, i) => `Advanced Skill ${String(i + 1).padStart(2, '0')}`),
};

const longTitleProfile = {
  ...baseProfile,
  showPhoto: false,
  experience: [{
    id: 'long-title',
    role: 'SeniorInternationalizationInfrastructureArchitect',
    company: 'NorthwindSystems',
    duration: 'January 2020 — December 2026',
    highlights: ['Delivered localization infrastructure across distributed product surfaces.'],
  }],
};

const longContactProfile = {
  ...baseProfile,
  showPhoto: false,
  portfolioUrl: `https://portfolio.example.com/${'abcdefghij1234567890'.repeat(18)}unbrokenportfolioend`,
};

const sidebarBreakProfile = {
  ...baseProfile,
  showPhoto: false,
  skills: Array.from({ length: 5 }, (_, i) => `Advanced Skill ${String(i + 1).padStart(2, '0')}`),
};

function loadCatalog() {
  const index = JSON.parse(readFileSync(join(ROOT, 'templates/index.json'), 'utf8')).templates;
  return index.map((entry) => {
    const preset = JSON.parse(readFileSync(join(ROOT, entry.file), 'utf8'));
    return { ...entry, preset };
  });
}

async function renderAndInspect(browser, preset, profile, label, shotPath = null) {
  const page = await browser.newPage({ viewport: { width: 900, height: 1200 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${String(e).slice(0, 160)}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 160)}`); });
  try {
    const html = buildSheetDocumentHtml(profile, preset.customization);
    await page.setContent(html, { waitUntil: 'domcontentloaded', timeout: 15000 });
    await page.waitForFunction(() => window.__resumePageCount >= 1, null, { timeout: 12000 });
    const result = await page.evaluate(() => {
      const pages = Array.from(document.querySelectorAll('.resumePage'));
      return {
        declared: window.__resumePageCount,
        pages: pages.length,
        blankPages: pages.map((p, i) => ((p.textContent || '').replace(/\s+/g, '').length < 8 ? i + 1 : 0)).filter(Boolean),
        overflowPages: pages.map((p, i) => {
          const pr = p.getBoundingClientRect();
          let hits = 0;
          for (const el of Array.from(p.querySelectorAll('*'))) {
            const r = el.getBoundingClientRect();
            if (r.width > 0 && r.right > pr.right + 3) hits++;
          }
          return hits ? i + 1 : 0;
        }).filter(Boolean),
        verticalOverflowPages: pages.map((p, i) => {
          const pr = p.getBoundingClientRect();
          let hits = 0;
          // Content blocks/items only: the colored sidebar shell intentionally
          // extends to the physical bottom and may be clipped behind overflow:hidden
          // after a masthead; that is paint, not lost resume content.
          for (const el of Array.from(p.querySelectorAll('[data-block],[data-split-item]'))) {
            const r = el.getBoundingClientRect();
            if (r.height > 0 && r.bottom > pr.bottom + 3) hits++;
          }
          return hits ? i + 1 : 0;
        }).filter(Boolean),
        text: pages.map((p) => (p.textContent || '').replace(/\s+/g, ' ').trim()).join('\n---PAGE---\n'),
        pageTexts: pages.map((p) => (p.textContent || '').replace(/\s+/g, ' ').trim()),
        skillsPresent: new Set(Array.from(document.querySelectorAll('.resumePage [data-split-item]')).map((el) => ((el.textContent || '').match(/Advanced Skill \d{2,3}/) ?? [null])[0]).filter(Boolean)).size,
        sideContinuation: pages.slice(1).map((p) => /Advanced Skill (1[3-9][0-9]|140)/.test(p.textContent || '')).some(Boolean),
        longTitleOverflow: Array.from(document.querySelectorAll('.resumePage div')).some((el) => (
          el.children.length === 2 && el.children[0].tagName === 'SPAN' && el.children[1].tagName === 'SPAN' &&
          /\d{4}/.test(el.children[1].textContent || '') && el.children[0].scrollWidth > el.children[0].clientWidth + 2
        )),
      };
    });
    if (errors.length) result.errors = errors;
    if (shotPath) {
      await page.locator('.resumePage').first().screenshot({ path: shotPath });
    }
    return result;
  } finally {
    await page.close();
  }
}

async function launchBrowser() {
  if (executablePath) return chromium.launch({ executablePath, headless: true });
  return chromium.launch({ channel: 'chrome', headless: true });
}

const catalog = loadCatalog();
if (catalog.length !== 50) throw new Error(`expected 50 catalog entries, got ${catalog.length}`);
const browser = await launchBrowser();
const report = [];
const failures = [];
try {
  for (const entry of catalog) {
    const shot = SHOTS ? join(SHOTS, `${entry.id}.png`) : null;
    const standard = await renderAndInspect(browser, entry.preset, baseProfile, 'standard', shot);
    const row = { id: entry.id, name: entry.name, layout: entry.preset.customization.layout, pages: standard.pages };
    if (standard.declared !== standard.pages) failures.push(`${entry.id}: declared ${standard.declared} pages but rendered ${standard.pages}`);
    if (!standard.pages) failures.push(`${entry.id}: no pages rendered`);
    if (standard.blankPages.length) failures.push(`${entry.id}: blank page(s) ${standard.blankPages.join(',')}`);
    if (standard.overflowPages.length) failures.push(`${entry.id}: horizontal overflow on page(s) ${standard.overflowPages.join(',')}`);
    if (standard.verticalOverflowPages.length) failures.push(`${entry.id}: vertical overflow on page(s) ${standard.verticalOverflowPages.join(',')}`);
    if (standard.errors?.length) failures.push(`${entry.id}: ${standard.errors[0]}`);
    if (!standard.text.includes('Senior Product Engineer')) failures.push(`${entry.id}: missing main experience text in DOM order`);
    report.push(row);
    console.log(`ok ${entry.id} — ${standard.pages} page(s)`);
  }

  // Sidebar/two-column stress: 140 long skills force the narrow rail beyond one page;
  // continuation text must appear on a later physical sheet, not disappear.
  for (const entry of catalog.filter((e) => ['sidebar-left', 'sidebar-right', 'two-column'].includes(e.preset.customization.layout))) {
    const dense = await renderAndInspect(browser, entry.preset, denseProfile, 'dense-side');
    if (dense.declared !== dense.pages) failures.push(`${entry.id}: dense declared ${dense.declared} pages but rendered ${dense.pages}`);
    if (dense.blankPages.length) failures.push(`${entry.id}: dense blank page(s) ${dense.blankPages.join(',')}`);
    if (dense.overflowPages.length) failures.push(`${entry.id}: dense horizontal overflow on page(s) ${dense.overflowPages.join(',')}`);
    if (dense.verticalOverflowPages.length) failures.push(`${entry.id}: dense vertical overflow on page(s) ${dense.verticalOverflowPages.join(',')}`);
    if (dense.skillsPresent !== 140) failures.push(`${entry.id}: dense rendered ${dense.skillsPresent}/140 stress skills`);
    if (dense.errors?.length) failures.push(`${entry.id}: dense ${dense.errors[0]}`);
    if (dense.pages < 2) failures.push(`${entry.id}: dense sidebar stress unexpectedly stayed on one page`);
    // Comma/inline skill widgets can legitimately fit all 140 short labels on
    // the first rail page. Continuation is required only when the inventory
    // actually crosses the first page boundary; vertical clipping is already
    // rejected above either way.
    const firstRailPageComplete = /Advanced Skill 140/.test(dense.pageTexts[0] ?? '');
    if (!firstRailPageComplete && !dense.sideContinuation) failures.push(`${entry.id}: sidebar continuation skills missing after page 1`);
  }

  // Long unbroken role/title text must wrap inside its flex allocation rather
  // than spill underneath a right-aligned date in narrow columns.
  const rightDateSource = catalog.find((e) => e.preset.customization.layout !== 'single' && e.preset.customization.datePosition === 'right');
  if (!rightDateSource) throw new Error('no right-date multi-column preset available for title regression');
  const longTitle = await renderAndInspect(browser, rightDateSource.preset, longTitleProfile, 'long-title');
  if (longTitle.longTitleOverflow) failures.push(`${rightDateSource.id}: long entry title overflows toward right-aligned date`);

  // Contact links use inline-flex rows in mastheads. A truly unbroken URL
  // segment must wrap inside the header rather than extend past overflow:hidden.
  const mastheadSource = catalog.find((e) => e.preset.customization.layout === 'two-column');
  const compactSource = catalog.find((e) => e.id === 'tech-mono');
  if (!mastheadSource || !compactSource) throw new Error('no masthead/compact presets available for contact regression');
  for (const source of [mastheadSource, compactSource]) {
    const longContact = await renderAndInspect(browser, source.preset, longContactProfile, 'long-contact');
    if (longContact.overflowPages.length) failures.push(`${source.id}: unbroken contact URL overflows page(s) ${longContact.overflowPages.join(',')}`);
    if (!longContact.text.includes('unbrokenportfolioend')) failures.push(`${source.id}: unbroken contact URL tail missing`);
  }

  const sidebarSource = catalog.find((e) => e.preset.customization.layout === 'sidebar-left');
  if (!sidebarSource) throw new Error('no sidebar-left preset available for sidebar regressions');

  // Manual section page breaks apply to sidebar headings too: skills must
  // leave the contact page when pinned to a fresh sheet, even if they would fit.
  const breakPreset = JSON.parse(JSON.stringify(sidebarSource.preset));
  breakPreset.customization.pageBreakBefore = ['skills'];
  const manualBreak = await renderAndInspect(browser, breakPreset, sidebarBreakProfile, 'manual-sidebar-break');
  if ((manualBreak.pageTexts[0] ?? '').includes('Advanced Skill 01')) failures.push(`${sidebarSource.id}: sidebar skills ignored manual page break`);
  if (!manualBreak.pageTexts.slice(1).some((t) => t.includes('Advanced Skill 01'))) failures.push(`${sidebarSource.id}: sidebar skills missing after manual page break`);

  // Regression for proficiency-bar inventories: row spacing must be part of
  // each measured slice, otherwise Chromium clips rows at the fixed page edge.
  const barsPreset = JSON.parse(JSON.stringify(sidebarSource.preset));
  barsPreset.customization.skillDisplay = 'bars';
  const bars = await renderAndInspect(browser, barsPreset, denseProfile, 'dense-bars');
  if (bars.verticalOverflowPages.length) failures.push('bars regression: vertical overflow on page(s) ' + bars.verticalOverflowPages.join(','));
  if (bars.skillsPresent !== 140) failures.push(`bars regression: rendered ${bars.skillsPresent}/140 stress skills`);
} finally {
  await browser.close();
}

if (SHOTS) writeFileSync(join(SHOTS, 'render-validation.json'), JSON.stringify(report, null, 2));
if (failures.length) {
  console.error(`\n${failures.length} render validation failure(s):`);
  for (const f of failures) console.error(`- ${f}`);
  process.exit(1);
}
console.log(`\nvalidated ${catalog.length} templates; dense sidebar continuation passed for ${catalog.filter((e) => ['sidebar-left', 'sidebar-right', 'two-column'].includes(e.preset.customization.layout)).length} multi-column layouts`);
