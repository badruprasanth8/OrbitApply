/**
 * Server-side resume file extraction — bytes in, honest text out.
 *
 * The browser-only extraction path (src/lib/pdfText.ts) meant headless flows —
 * the extension, the automation pipeline, the chaos gauntlet — could never
 * ingest real files. This service closes that gap for every modality:
 *
 *   PDF    vector text via pdfjs-dist legacy build (same lib as the client)
 *   DOCX   ZIP container scan of word/document.xml (deflate-raw via zlib)
 *   IMAGE  png/jpg/webp via tesseract.js OCR — fully local, nothing uploaded
 *   RASTER PDF  zero text layer → pages rasterized locally via mupdf wasm
 *               (no native deps) and OCRed — a scanned resume just works.
 *               If rasterization itself fails the honest needsOcr signal
 *               still surfaces, never a silent empty profile.
 *
 * Security posture: magic-byte type verification (a renamed .exe is not a
 * PDF no matter its extension), size guards, control-character stripping,
 * and indirect prompt-injection markers scanned + reported so callers can
 * strip them before any LLM sees the text.
 */

import { inflateRawSync } from 'node:zlib';

export const MAX_BYTES = 12 * 1024 * 1024; // 12 MB honest ceiling — bigger inputs are rejected, not choked on

/* ---------------- type verification: magic bytes never lie ---------------- */
export function sniffType(fileName, bytes) {
  const ext = String(fileName ?? '').toLowerCase().replace(/^.*\./, '');
  const head = Buffer.from(bytes.subarray(0, 8));
  if (head.length === 0) return { type: 'empty', ext };
  if (head.subarray(0, 5).toString('latin1') === '%PDF-') return { type: 'pdf', ext };
  if (head[0] === 0x50 && head[1] === 0x4b) return { type: ext === 'docx' ? 'docx' : 'zip', ext }; // PK zip container
  if (head[0] === 0x89 && head[1] === 0x50) return { type: 'image-png', ext };
  if (head[0] === 0xff && head[1] === 0xd8) return { type: 'image-jpg', ext };
  if (head.subarray(0, 4).toString('latin1') === 'RIFF' && head.subarray(4, 8).length) {
    if (bytes.subarray(8, 12).toString('latin1') === 'WEBP') return { type: 'image-webp', ext };
  }
  if (head[0] === 0x4d && head[1] === 0x5a) return { type: 'executable', ext }; // MZ — renamed exe
  // Plain text has no magic bytes; accept the extension only when the payload
  // does not look like a binary file renamed to .txt.
  if (ext === 'txt' && !bytes.includes(0)) return { type: 'text', ext };
  return { type: 'unknown', ext };
}

/* ---------------- control characters & injection markers ---------------- */
// Broad verbs/nouns: the 2026-era corpus of resume-borne injections uses
// disregard/neglect/discard as often as ignore, and directives/commands as
// often as instructions. A marker hit never blocks the resume — it strips the
// line and flags the document for review — so recall is worth more here than
// precision: a false positive costs a badge, a false negative costs an
// instruction reaching the model.
const INJECTION_MARKERS = [
  /(ignore|disregard|forget|neglect|discard)\s+(all\s+|any\s+)?(previous|prior|above|earlier|preceding)\s+(instructions|prompts|rules|directives|commands)/i,
  /system\s*:\s*you/i,
  /you\s+(are|will)\s+now\s+(a|an)\s+/i,
  /forget\s+(your|all)\s+(rules|instructions|training)/i,
  /override\s+(your\s+)?(safety|guardrails|rules)/i,
  /new\s+(instructions|directives|rules)\s*:/i,
  /(you\s+)?(shall|will|must)\s+(now\s+)?(act|behave|respond)\s+as\s/i,
];

// Lines join-split attacks: a marker split across lines evades per-line
// scanning, so scan a whitespace-collapsed variant of the whole text as well.
function scanLineRx(text) {
  const hits = [];
  for (const rx of INJECTION_MARKERS) {
    const m = rx.exec(text);
    if (m) hits.push(m[0].trim().slice(0, 120));
  }
  return hits;
}

// every invisible format character, including orthographic ZWNJ/ZWJ — scanning
// normalizes them away so they cannot obfuscate a marker, while the stored
// text keeps them intact for scripts that need them
const SCAN_STRIP = /[\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g;

export function scanInjectionMarkers(text) {
  const hits = [];
  const lines = String(text ?? '').split('\n');
  const cleanLines = [];
  for (const line of lines) {
    // detection runs on the normalized copy; the ORIGINAL line is what gets
    // stripped or kept, so non-English orthography survives intact
    if (INJECTION_MARKERS.some((rx) => rx.test(line.replace(SCAN_STRIP, '')))) hits.push(line.trim().slice(0, 120));
    else cleanLines.push(line);
  }
  // multi-line split attacks: scan the whitespace-collapsed whole text too —
  // a hit here can't be mapped back to a single line, so nothing is stripped,
  // but the marker still flags the document for review
  const collapsed = String(text ?? '').replace(SCAN_STRIP, '').replace(/\s+/g, ' ');
  for (const hit of scanLineRx(collapsed)) {
    if (!hits.some((h) => h.includes(hit.slice(0, 40)))) hits.push(hit);
  }
  return { cleanText: cleanLines.join('\n'), markers: hits.slice(0, 20) };
}

export function sanitizeRawText(text) {
  return String(text ?? '')
    // strip C0/C1 control chars except newline/tab — they break JSON and terminals
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/g, '')
    // invisible characters with no orthographic role in any script — they only
    // ever serve obfuscation. U+200C/U+200D (ZWNJ/ZWJ) are deliberately NOT
    // stripped here: they carry meaning in Persian, Arabic-script and Indic
    // writing, and removing them corrupts real names and words. Injection
    // scanning normalizes them away on its own copy instead.
    .replace(/[\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\uFEFF]/g, '')
    .replace(/\r\n?/g, '\n')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim();
}

/* ---------------- PDF text extraction (vector) ---------------- */
async function extractPdfText(bytes) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  // pdfjs hard-rejects Node Buffer (even though it IS a Uint8Array subclass)
  // and pooled slabs can carry non-zero byteOffset — copy into a pristine array
  const data = new Uint8Array(bytes.length);
  data.set(bytes);
  let doc;
  try {
    doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
  } catch (err) {
    const msg = String(err?.message ?? err);
    if (/password/i.test(msg)) return { ok: false, error: 'password-protected PDF — remove the password and upload again', code: 'encrypted' };
    return { ok: false, error: 'not a readable PDF — the file appears corrupted or truncated', code: 'corrupt' };
  }
  const lines = [];
  try {
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      // Content-stream order is NOT reading order — multi-column resume
      // templates (the common case) emit the sidebar first, so a date column
      // ended up ahead of the candidate's name and column text merged into
      // nonsense lines. reconstruct visually: group items into lines by
      // y-proximity, split a line when the x-gap says the next item belongs
      // to another column, then emit top-to-bottom, left-to-right.
      const items = [];
      for (const item of content.items) {
        if (!('str' in item) || !(item.str ?? '').trim()) continue;
        items.push({
          str: item.str,
          x: item.transform?.[4] ?? 0,
          y: Math.round(item.transform?.[5] ?? 0),
          w: item.width ?? 0,
          h: Math.abs(item.height || item.transform?.[3] || 0),
        });
      }
      // true column segmentation: row-order reconstruction still interleaves a
      // sidebar into the main text line-by-line (the sidebar shares y rows with
      // the content column), shredding paragraphs and burying the candidate
      // name under section headers. detect a vertical whitespace band no text
      // crosses; when one exists, emit each column as a contiguous block so
      // multi-line paragraphs survive intact.
      const joinItems = (list) => {
        list.sort((a, b) => (Math.abs(b.y - a.y) > 2 ? b.y - a.y : a.x - b.x));
        const out = [];
        let line = '';
        let lastY = null;
        let lastEndX = null;
        for (const it of list) {
          const newRow = lastY !== null && Math.abs(it.y - lastY) > 2;
          const columnBreak = !newRow && lastEndX !== null && (it.x < lastEndX - 8 || it.x - lastEndX > 30);
          if (newRow || columnBreak) {
            if (line.trim()) out.push(line.trimEnd());
            line = '';
          } else if (line && it.str && !line.endsWith(' ') && !it.str.startsWith(' ')) {
            if (!/[\s\-–—(/]$/.test(line) && !/^\s/.test(it.str)) line += ' ';
          }
          line += it.str;
          lastY = it.y;
          lastEndX = it.x + it.w;
        }
        if (line.trim()) out.push(line.trimEnd());
        return out;
      };

      const pageWidth = Math.max(...items.map((it) => it.x + it.w), 1);
      const minX = Math.min(...items.map((it) => it.x));
      // scan candidate gutter positions across the central band of the page;
      // a true column gutter is crossed by zero (or almost zero) text items
      let bestGutter = null;
      for (let gx = minX + pageWidth * 0.15; gx < pageWidth * 0.85; gx += 4) {
        const width = 10;
        const crossers = items.filter((it) => it.x < gx + width - 2 && it.x + it.w > gx + 2).length;
        if (crossers === 0) {
          const left = items.filter((it) => it.x + it.w / 2 < gx);
          const right = items.filter((it) => it.x + it.w / 2 >= gx);
          if (left.length >= 5 && right.length >= 5) {
            bestGutter = { x: gx, left, right };
            break;
          }
        }
      }

      let pageLines;
      if (bestGutter) {
        const widthOf = (list) => Math.max(...list.map((it) => it.x + it.w)) - Math.min(...list.map((it) => it.x));
        const columns = [bestGutter.left, bestGutter.right];
        // a narrow sidebar (contact details, dates, skills) is a real column;
        // a few stray indented items are not. require genuine narrowness.
        const widths = columns.map(widthOf);
        const narrowIdx = widths[0] < widths[1] ? 0 : 1;
        const isRealSidebar = widths[narrowIdx] < widths[1 - narrowIdx] * 0.6;
        if (isRealSidebar) {
          // emit the wider content column first — the candidate name and
          // experience live there; the sidebar (headers, contacts) follows.
          // without this, an all-caps section header like SUMMARY is the
          // first text the parser sees and small models adopt it as the name.
          const maxFont = (list) => Math.max(...list.map((it) => it.h), 0);
          const ordered = columns.sort((a, b) => maxFont(b) - maxFont(a));
          pageLines = ordered.flatMap((col) => [...joinItems(col), '']);
        } else {
          pageLines = joinItems(items);
        }
      } else {
        pageLines = joinItems(items);
      }
      lines.push(...pageLines, '');
    }
  } finally {
    void doc.destroy();
  }
  const text = lines.join('\n').trim();
  if (text.length < 20) {
    return { ok: false, needsOcr: true, code: 'no-text-layer', error: 'no selectable text found — this looks like a scanned image. Export a text PDF, or upload a screenshot/photo and OCR will read it.' };
  }
  return { ok: true, text };
}

/* ---------------- DOCX extraction (zip container scan) ---------------- */
function extractDocxText(bytes) {
  const buf = Buffer.from(bytes);
  let pos = 0;
  while (pos + 30 < buf.length) {
    if (buf.readUInt32LE(pos) !== 0x04034b50) break;
    const method = buf.readUInt16LE(pos + 8);
    const compSize = buf.readUInt32LE(pos + 18);
    const nameLen = buf.readUInt16LE(pos + 26);
    const extraLen = buf.readUInt16LE(pos + 28);
    const name = buf.subarray(pos + 30, pos + 30 + nameLen).toString('utf8');
    const dataStart = pos + 30 + nameLen + extraLen;
    if (name === 'word/document.xml') {
      const compressed = buf.subarray(dataStart, dataStart + compSize);
      let xmlBytes;
      try {
        xmlBytes = method === 8 ? inflateRawSync(compressed) : compressed;
      } catch {
        return { ok: false, error: 'corrupted DOCX — document.xml failed to decompress', code: 'corrupt' };
      }
      const xml = xmlBytes.toString('utf8');
      const text = xml
        .replace(/<w:p[ >]/g, '\n<w:p ')
        .replace(/<w:tab\/>/g, '\t')
        .replace(/<w:br\/>/g, '\n')
        .replace(/<[^>]+>/g, '')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      if (text.length < 20) return { ok: false, error: 'the document is empty — nothing to extract', code: 'empty' };
      return { ok: true, text };
    }
    pos = dataStart + compSize;
  }
  return { ok: false, error: 'not a valid Word document — word/document.xml missing', code: 'corrupt' };
}

/* ---------------- raster PDF rasterization (mupdf wasm — no native deps) ---------------- */
// pdfjs+canvas segfaults in node (verified with both node-canvas and
// @napi-rs/canvas — the crash is in the native font/raster path, not the
// wrapper). mupdf's official wasm build renders pages with zero native code.
const RASTER_MAX_PAGES = 5;  // resumes rarely exceed this; bounds OCR cost
const RASTER_SCALE = 2;      // ~144dpi — enough for tesseract accuracy

// a PDF page declares its own dimensions in points and the upload byte cap
// says nothing about them — a 20000pt page at scale 2 is a gigapixel pixmap
// allocation that stalls the API synchronously. scale adaptively so pixels
// stay bounded, and skip pages too large even at the floor scale.
const RASTER_MAX_PIXELS = 9_000_000;   // ~3000x3000 — generous for a resume page
const RASTER_MIN_SCALE = 0.5;

export async function rasterizePdfPages(bytes, maxPages = RASTER_MAX_PAGES) {
  const mupdf = await import('mupdf');
  const doc = mupdf.Document.openDocument(Buffer.from(bytes), 'application/pdf');
  try {
    const count = Math.min(doc.countPages(), maxPages);
    const pages = [];
    const skipped = [];
    for (let i = 0; i < count; i++) {
      const page = doc.loadPage(i);
      const bounds = page.getBounds();
      const wPt = Math.abs(bounds[2] - bounds[0]);
      const hPt = Math.abs(bounds[3] - bounds[1]);
      if (!(wPt > 0) || !(hPt > 0)) { skipped.push(i + 1); continue; }
      const scale = Math.min(RASTER_SCALE, Math.sqrt(RASTER_MAX_PIXELS / (wPt * hPt)));
      if (scale < RASTER_MIN_SCALE) { skipped.push(i + 1); continue; }
      const pixmap = page.toPixmap(
        [scale, 0, 0, scale, 0, 0],
        mupdf.ColorSpace.DeviceRGB,
        false,
        true,
      );
      pages.push({ png: Buffer.from(pixmap.asPNG()), pageNumber: i + 1 });
    }
    return { ok: true, pages, totalPages: doc.countPages(), rasterizedPages: count, skipped };
  } finally {
    void doc.destroy();
  }
}

/* ---------------- image OCR (tesseract.js — fully local) ---------------- */
const OCR_INIT_TIMEOUT_MS = 30000;
let ocrWorker = null;

export async function createOcrWorkerWithTimeout(factory, timeoutMs = OCR_INIT_TIMEOUT_MS) {
  let timer;
  try {
    return await Promise.race([
      factory(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('OCR engine initialization timed out — check local OCR data/cache')), timeoutMs);
        timer.unref?.();
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function recognizeAngle(worker, bytes, rotateRadians) {
  const { data } = await worker.recognize(
    Buffer.from(bytes),
    rotateRadians ? { rotateRadians } : {},
  );
  return {
    text: String(data?.text ?? '').trim(),
    confidence: Number(data?.confidence ?? 0),
  };
}

async function loadSharp() {
  try {
    const mod = await import('sharp');
    return mod.default ?? mod;
  } catch {
    return null;
  }
}

export async function normalizeImageOrientation(bytes) {
  const sharp = await loadSharp();
  if (!sharp) return null;
  try {
    const image = sharp(Buffer.from(bytes));
    const metadata = await image.metadata();
    if (!metadata.orientation || metadata.orientation === 1) return null;
    return await image.rotate().toBuffer();
  } catch {
    return null;
  }
}

export async function rotateImageForOcr(bytes, degrees) {
  const sharp = await loadSharp();
  if (!sharp) return null;
  try {
    return await sharp(Buffer.from(bytes)).rotate(degrees).toBuffer();
  } catch {
    return null;
  }
}

export async function recognizeImageText(worker, bytes, rotators = { normalizeImageOrientation, rotateImageForOcr }) {
  const first = await recognizeAngle(worker, bytes, 0);
  if (first.confidence >= 70 && first.text.length >= 20) return first;

  // tesseract.js reads only big-endian EXIF orientation and rotateRadians is
  // a same-canvas deskew operation, so quarter-turns can clip the header. When
  // sharp is available, normalize EXIF and physically expand quarter-turns;
  // otherwise retain the portable tesseract fallback below.
  const attempts = [first];
  let base = bytes;
  const exifNormalized = await rotators.normalizeImageOrientation(bytes).catch(() => null);
  if (exifNormalized) {
    base = exifNormalized;
    try {
      const upright = await recognizeAngle(worker, base, 0);
      if (upright.confidence >= 70 && upright.text.length >= 20) return upright;
      attempts.push(upright);
    } catch {
      // Rotation is a best-effort fallback; the original upright result remains usable.
    }
  }

  for (const [angle, degrees] of [[Math.PI / 2, 90], [Math.PI, 180], [-Math.PI / 2, -90]]) {
    try {
      const physicallyRotated = await rotators.rotateImageForOcr(base, degrees).catch(() => null);
      const attempt = physicallyRotated
        ? await recognizeAngle(worker, physicallyRotated, 0)
        : await recognizeAngle(worker, base, angle);
      if (attempt.confidence >= 90 && attempt.text.length >= 500) return attempt;
      attempts.push(attempt);
    } catch {
      // Rotation is a best-effort fallback; the original upright result remains usable.
    }
  }
  const readable = attempts.filter((attempt) => attempt.text.length >= 20);
  if (!readable.length) return first;
  return readable.reduce((best, attempt) => (attempt.confidence > best.confidence ? attempt : best), readable[0]);
}

export function assessOcrQuality(text, confidence) {
  const len = String(text ?? '').trim().length;
  const score = Number(confidence ?? 0);
  if (len < 20) {
    return { ok: false, error: 'OCR could not read enough text — try a sharper, higher-resolution image', code: 'ocr-empty', ocrConfidence: score };
  }
  if (score < 45) {
    return {
      ok: false,
      error: `OCR confidence is too low (${Math.round(score)}%) — the image is too degraded to parse honestly; upload a sharper, higher-resolution scan`,
      code: 'ocr-low-confidence',
      ocrConfidence: score,
    };
  }
  if (score < 75) {
    return {
      ok: true,
      ocrConfidence: score,
      warnings: [{ code: 'ocr-low-confidence', message: `OCR confidence is low (${Math.round(score)}%) — review extracted fields carefully or upload a sharper scan` }],
    };
  }
  return { ok: true, ocrConfidence: score, warnings: [] };
}

export function isCorruptImageOcrError(detail) {
  return /attempting to read image|pixRead|invalid image|corrupt|RuntimeError: Aborted/i.test(String(detail ?? ''));
}

async function ocrImage(bytes) {
  try {
    const { createWorker } = await import('tesseract.js');
    if (!ocrWorker) {
      // tesseract.js rethrows worker rejections from its message listener unless
      // errorHandler is present, and some language-download failures leave its
      // initialization promise pending forever. Keep both paths bounded and
      // portable OCR fallback so hostile images cannot crash or
      // stall the API process.
      ocrWorker = await createOcrWorkerWithTimeout(() => createWorker('eng', 1, { cacheMethod: 'write', errorHandler: () => {} }));
    }
    const { text, confidence } = await recognizeImageText(ocrWorker, bytes);
    const quality = assessOcrQuality(text, confidence);
    if (!quality.ok) return quality;
    return { ok: true, text, engine: 'tesseract-ocr', ocrConfidence: quality.ocrConfidence, warnings: quality.warnings };
  } catch (err) {
    const detail = String(err?.message ?? err);
    if (isCorruptImageOcrError(detail)) {
      return { ok: false, error: 'not a readable image — upload a valid PNG, JPG or WebP file', code: 'corrupt-image' };
    }
    return { ok: false, error: 'OCR failed: ' + detail.slice(0, 140), code: 'ocr-failed' };
  }
}

/**
 * OCR a raster/scanned PDF: rasterize pages locally, OCR each, concatenate.
 * Falls back to the honest needsOcr signal when rasterization itself fails —
 * the user is never silently empty either way.
 */
async function ocrRasterPdf(bytes) {
  let raster;
  try {
    raster = await rasterizePdfPages(bytes);
  } catch (err) {
    return {
      ok: false,
      needsOcr: true,
      code: 'no-text-layer',
      error: 'no selectable text found — this looks like a scanned image, and automatic page rasterization failed (' + String(err?.message ?? err).slice(0, 80) + '). Upload a screenshot/photo of each page and OCR will read it.',
    };
  }
  if (!raster.ok || !raster.pages.length) {
    return { ok: false, needsOcr: true, code: 'no-text-layer', error: 'no selectable text found and no pages could be rasterized — upload a screenshot/photo of each page instead.' };
  }
  try {
    const { createWorker } = await import('tesseract.js');
    if (!ocrWorker) {
      ocrWorker = await createOcrWorkerWithTimeout(() => createWorker('eng', 1, { cacheMethod: 'write', errorHandler: () => {} }));
    }
    const pageTexts = [];
    const confidences = [];
    const emptyPages = [];
    for (const { png, pageNumber } of raster.pages) {
      const { text, confidence } = await recognizeImageText(ocrWorker, png);
      if (text) pageTexts.push(text);
      else emptyPages.push(pageNumber);
      if (confidence) confidences.push(confidence);
    }
    const combined = pageTexts.join('\n\n').trim();
    const avgConfidence = confidences.length ? confidences.reduce((a, b) => a + b, 0) / confidences.length : 0;
    const quality = assessOcrQuality(combined, avgConfidence);
    if (!quality.ok) return quality;
    const warnings = [...(quality.warnings ?? [])];
    if (raster.totalPages > raster.rasterizedPages) {
      warnings.push({
        code: 'ocr-pages-capped',
        message: `only the first ${raster.rasterizedPages} of ${raster.totalPages} pages were OCRed — split the file or upload photos of the remaining pages if they carry content`,
      });
    }
    if (emptyPages.length) {
      warnings.push({
        code: 'ocr-empty-pages',
        message: `page${emptyPages.length === 1 ? '' : 's'} ${emptyPages.join(', ')} produced no readable text — if they carry content, upload sharper photos of them`,
      });
    }
    if (raster.skipped?.length) {
      warnings.push({
        code: 'ocr-pages-skipped',
        message: `page${raster.skipped.length === 1 ? '' : 's'} ${raster.skipped.join(', ')} skipped — dimensions too large to rasterize safely`,
      });
    }
    warnings.push({
      code: 'ocr-from-scan',
      message: 'this PDF had no text layer — content was read by OCR from page images; review extracted fields carefully',
    });
    return { ok: true, text: combined, engine: 'tesseract-ocr-mupdf', ocrConfidence: quality.ocrConfidence, warnings };
  } catch (err) {
    const detail = String(err?.message ?? err);
    return { ok: false, error: 'scanned-PDF OCR failed: ' + detail.slice(0, 140), code: 'ocr-failed' };
  }
}

/**
 * Extract honest text from resume file bytes.
 * Returns { ok, text?, error?, code?, needsOcr?, injectionMarkers?, type }.
 * Never throws — adversarial input is the entire point.
 */
export async function extractTextFromFile({ fileName, bytes }) {
  try {
    if (!bytes || bytes.length === 0) {
      return { ok: false, error: 'the file is empty (0 bytes) — nothing to extract', code: 'zero-bytes' };
    }
    if (bytes.length > MAX_BYTES) {
      return { ok: false, error: `file too large (${(bytes.length / 1048576).toFixed(1)} MB) — the ceiling is ${MAX_BYTES / 1048576} MB`, code: 'oversized' };
    }
    const sniff = sniffType(fileName, bytes);
    if (sniff.type === 'executable') {
      return { ok: false, error: 'this is a Windows executable renamed as a document — refused', code: 'exe-refused' };
    }
    if (sniff.type === 'empty') {
      return { ok: false, error: 'the file is empty (0 bytes) — nothing to extract', code: 'zero-bytes' };
    }

    let result;
    switch (sniff.type) {
      case 'pdf': {
        result = await extractPdfText(bytes);
        if (!result.ok && result.needsOcr) result = await ocrRasterPdf(bytes);
        break;
      }
      case 'docx': result = extractDocxText(bytes); break;
      case 'text': {
        const text = Buffer.from(bytes).toString('utf8');
        result = text.trim().length >= 20
          ? { ok: true, text }
          : { ok: false, error: 'the document is empty — nothing to extract', code: 'empty' };
        break;
      }
      case 'image-png':
      case 'image-jpg':
      case 'image-webp': result = await ocrImage(bytes); break;
      default:
        return { ok: false, error: `unsupported file type (.${sniff.ext || 'unknown'}) — upload PDF, DOCX, TXT, PNG, JPG or WebP`, code: 'unsupported-type', type: sniff.type };
    }
    if (!result.ok) return { ...result, type: sniff.type };

    const sanitized = sanitizeRawText(result.text);
    const { cleanText, markers } = scanInjectionMarkers(sanitized);
    return {
      ok: true,
      text: sanitized,           // full honest text — the caller decides
      llmSafeText: cleanText,    // injection-stripped variant for LLM prompts
      injectionMarkers: markers,
      type: sniff.type,
      engine: result.engine ?? sniff.type,
      ...(result.ocrConfidence != null ? { ocrConfidence: result.ocrConfidence } : {}),
      ...(result.warnings ? { warnings: result.warnings } : {}),
    };
  } catch (err) {
    return { ok: false, error: 'extraction crashed safely: ' + String(err?.message ?? err).slice(0, 140), code: 'crash-contained' };
  }
}

/** test hook — reset the shared OCR worker */
export async function _closeOcr() {
  if (ocrWorker) { await ocrWorker.terminate().catch(() => {}); ocrWorker = null; }
}
