/**
 * Parametric export service — the server half of the single-renderer
 * architecture. The SAME shared engine (`shared/resumeSheet.mjs`) that the
 * client preview uses builds the document here; the SAME inline bootstrap
 * packer measures and paginates inside headless Chromium, so the PDF's
 * pagination is structurally identical to what the user saw on screen.
 * `previewPageCount` is verified against the produced PDF and reported
 * honestly in response headers.
 */
import { buildSheetDocumentHtml } from '../../shared/resumeSheet.mjs';
import { customizationFromLegacy, mergeCustomization } from '../../shared/customizationBridge.mjs';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** load a pure-JSON template preset from templates/<id>.json (the same files
 *  the client registry is generated from) */
export function loadTemplatePreset(id) {
  try {
    return JSON.parse(readFileSync(join(ROOT, 'templates', `${id}.json`), 'utf8'));
  } catch {
    return null;
  }
}

export function listTemplatePresets() {
  try {
    const idx = JSON.parse(readFileSync(join(ROOT, 'templates', 'index.json'), 'utf8'));
    return idx.templates.map((t) => ({ id: t.id, name: t.name }));
  } catch {
    return [];
  }
}

/** resolve the effective customization server-side: explicit customization
 *  wins; otherwise bridge the legacy design, anchored on the template preset
 *  when only a templateId is supplied */
export function resolveServerCustomization(body) {
  if (body?.customization && typeof body.customization === 'object' && body.customization.layout) {
    return mergeCustomization(customizationFromLegacy({}, false), body.customization);
  }
  const design = body?.design ?? body?.profile?.design ?? {};
  const showPhoto = Boolean(body?.profile?.showPhoto);
  const bridged = customizationFromLegacy(design, showPhoto);
  const preset = design.templateId ? loadTemplatePreset(design.templateId) : null;
  if (!preset) return bridged;
  const hasOverrides = Object.keys(design ?? {}).some((k) => k !== 'templateId');
  if (!hasOverrides) {
    return { ...preset.customization, showPhoto: showPhoto && preset.customization.showPhoto };
  }
  return mergeCustomization(preset.customization, bridged);
}

export function compileSheetHtml(profile, customization) {
  return buildSheetDocumentHtml(profile, customization);
}

function countPdfPages(buf) {
  // count page objects in the PDF byte stream — honest structural count,
  // not a heuristic on content
  const text = buf.toString('latin1');
  return (text.match(/\/Type\s*\/Page[^s]/g) ?? []).length;
}

async function launchChromium() {
  const { chromium } = await import('playwright-core');
  try {
    return await chromium.launch({ headless: true });
  } catch {
    return await chromium.launch({ headless: true, channel: 'chrome' });
  }
}


/** Network policy for export rendering. Photos may be inline data URLs and
 * the stylesheet may use the two pinned Google Fonts hosts, but caller-controlled
 * URLs must never turn PDF export into a server-side request primitive. */
export function allowedResumeExportRequest(urlString) {
  if (/^(data|blob|about):/i.test(urlString)) return true;
  try {
    const url = new URL(urlString);
    if (!['https:', 'http:'].includes(url.protocol)) return false;
    return ['fonts.googleapis.com', 'fonts.gstatic.com'].includes(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

/**
 * Render the packed document in headless Chromium and export to PDF.
 * Returns { pdf, renderedPages, pdfPages, parity, previewPageCount }.
 */
export async function exportParametricPdf(profile, customization, { previewPageCount } = {}) {
  const html = buildSheetDocumentHtml(profile, customization);
  const browser = await launchChromium();
  try {
    const page = await browser.newPage();
    await page.route('**/*', (route) => {
      if (allowedResumeExportRequest(route.request().url())) return route.continue();
      return route.abort();
    });
    await page.setContent(html, { waitUntil: 'load' });
    // wait for the inline bootstrap packer — the same code that paginates the
    // live preview — then read the page count it computed in THIS browser
    await page.waitForFunction(() => window.__resumePageCount >= 1, null, { timeout: 10000 });
    const renderedPages = await page.evaluate(() => window.__resumePageCount);
    const pdf = await page.pdf({
      format: customization?.pageFormat === 'Letter' ? 'Letter' : 'A4',
      printBackground: true,
      margin: { top: 0, right: 0, bottom: 0, left: 0 },
    });
    const pdfPages = countPdfPages(pdf);
    const expected = Number.isFinite(previewPageCount) ? previewPageCount : renderedPages;
    return {
      pdf,
      renderedPages,
      pdfPages,
      previewPageCount: Number.isFinite(previewPageCount) ? previewPageCount : null,
      parity: pdfPages === expected && renderedPages === pdfPages,
    };
  } finally {
    await browser.close();
  }
}
