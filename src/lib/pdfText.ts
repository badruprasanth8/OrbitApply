// pdfText.ts — real text extraction for uploaded .pdf/.docx resumes.
// The wizard previously did file.text() on binary PDFs, scraping raw object
// fragments ("PDF-.", "%����") instead of content. This module uses pdfjs-dist
// for PDFs and a ZIP/XML scan for DOCX.

// lazy-loaded: pdfjs-dist is 542 KB raw / 155 KB gzipped and only needed the
// moment a user actually uploads a PDF — a static import puts it on the
// critical path of every page load (#162). the dynamic import splits it into
// an async chunk fetched on first use.
type PdfjsModule = typeof import('pdfjs-dist');
let pdfjsPromise: Promise<PdfjsModule> | null = null;
function loadPdfjs(): Promise<PdfjsModule> {
  if (!pdfjsPromise) {
    pdfjsPromise = import('pdfjs-dist').then((mod) => {
      try {
        // rspack/vite asset-module pattern — resolves to a served URL at build time
        mod.GlobalWorkerOptions.workerSrc = new URL(
          'pdfjs-dist/build/pdf.worker.min.mjs',
          import.meta.url
        ).toString();
      } catch {
        // pdfjs falls back to a main-thread fake worker — extraction still works
      }
      return mod;
    });
  }
  return pdfjsPromise;
}

/** Extract position-aware plain text from a PDF file (lines reconstructed from glyph coordinates). */
export async function extractPdfText(file: File): Promise<string> {
  const pdfjs = await loadPdfjs();
  const data = await file.arrayBuffer();
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise;
  const lines: string[] = [];
  try {
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      // Content-stream order is NOT reading order — multi-column resume
      // templates emit the sidebar first, burying the candidate's name under
      // dates/headers. Same visual reconstruction as the server extractor:
      // detect a vertical whitespace gutter no text crosses; emit the wider
      // content column as a contiguous block before the sidebar.
      interface Item { str: string; x: number; y: number; w: number; h: number }
      const items: Item[] = [];
      for (const item of content.items) {
        if (!('str' in item) || !(item as { str: string }).str.trim()) continue;
        const it = item as { str: string; transform: number[]; width?: number; height?: number };
        items.push({
          str: it.str,
          x: it.transform?.[4] ?? 0,
          y: Math.round(it.transform?.[5] ?? 0),
          w: it.width ?? 0,
          h: Math.abs(it.height || it.transform?.[3] || 0),
        });
      }
      const joinItems = (list: Item[]): string[] => {
        list.sort((a, b) => (Math.abs(b.y - a.y) > 2 ? b.y - a.y : a.x - b.x));
        const out: string[] = [];
        let line = '';
        let lastY: number | null = null;
        let lastEndX: number | null = null;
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

      let pageLines: string[];
      if (items.length === 0) {
        pageLines = [];
      } else {
        const pageWidth = Math.max(...items.map((it) => it.x + it.w), 1);
        const minX = Math.min(...items.map((it) => it.x));
        let bestGutter: { left: Item[]; right: Item[] } | null = null;
        for (let gx = minX + pageWidth * 0.15; gx < pageWidth * 0.85; gx += 4) {
          const width = 10;
          const crossers = items.filter((it) => it.x < gx + width - 2 && it.x + it.w > gx + 2).length;
          if (crossers === 0) {
            const left = items.filter((it) => it.x + it.w / 2 < gx);
            const right = items.filter((it) => it.x + it.w / 2 >= gx);
            if (left.length >= 5 && right.length >= 5) {
              bestGutter = { left, right };
              break;
            }
          }
        }
        if (bestGutter) {
          const widthOf = (list: Item[]) => Math.max(...list.map((it) => it.x + it.w)) - Math.min(...list.map((it) => it.x));
          const columns = [bestGutter.left, bestGutter.right];
          const widths = columns.map(widthOf);
          const narrowIdx = widths[0] < widths[1] ? 0 : 1;
          const isRealSidebar = widths[narrowIdx] < widths[1 - narrowIdx] * 0.6;
          if (isRealSidebar) {
            const maxFont = (list: Item[]) => Math.max(...list.map((it) => it.h), 0);
            const ordered = columns.sort((a, b) => maxFont(b) - maxFont(a));
            pageLines = ordered.flatMap((col) => [...joinItems(col), '']);
          } else {
            pageLines = joinItems(items);
          }
        } else {
          pageLines = joinItems(items);
        }
      }
      lines.push(...pageLines, ''); // page break
    }
  } finally {
    void doc.destroy();
  }
  return lines.join('\n');
}

/** Extract plain text from a DOCX file by scanning word/document.xml inside the ZIP container. */
export async function extractDocxText(file: File): Promise<string> {
  const buf = new Uint8Array(await file.arrayBuffer());
  const view = new DataView(buf.buffer);
  // scan ZIP local file headers for word/document.xml
  let pos = 0;
  while (pos + 30 < buf.length) {
    if (view.getUint32(pos, true) !== 0x04034b50) break;
    const method = view.getUint16(pos + 8, true);
    const compSize = view.getUint32(pos + 18, true);
    const nameLen = view.getUint16(pos + 26, true);
    const extraLen = view.getUint16(pos + 28, true);
    const name = new TextDecoder().decode(buf.slice(pos + 30, pos + 30 + nameLen));
    const dataStart = pos + 30 + nameLen + extraLen;
    if (name === 'word/document.xml') {
      let xmlBytes: Uint8Array;
      const compressed = buf.slice(dataStart, dataStart + compSize);
      if (method === 8) {
        const ds = new DecompressionStream('deflate-raw');
        const stream = new Blob([compressed]).stream().pipeThrough(ds);
        xmlBytes = new Uint8Array(await new Response(stream).arrayBuffer());
      } else {
        xmlBytes = compressed;
      }
      const xml = new TextDecoder().decode(xmlBytes);
      // paragraphs → newlines, runs → concatenated text; strip all other tags
      return xml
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
    }
    pos = dataStart + compSize;
  }
  throw new Error('word/document.xml not found in docx');
}

/** Type-aware extraction entry point for resume uploads. */
export async function extractResumeText(file: File): Promise<string> {
  if (/\.pdf$/i.test(file.name)) return extractPdfText(file);
  if (/\.docx$/i.test(file.name)) return extractDocxText(file);
  return file.text();
}

/** Server-augmented extraction result — text plus honest provenance. */
export interface SmartExtractionWarning {
  code: string;
  message: string;
}

export interface SmartExtraction {
  text: string;
  engine: string;
  injectionMarkers?: string[];
  ocrConfidence?: number;
  warnings?: SmartExtractionWarning[];
}

/**
 * Server-first extraction: the backend handles every modality the browser
 * cannot — OCR for images, honest typed errors for corrupted/encrypted/oversized
 * files, magic-byte verification for renamed executables. Falls back to the
 * client-side extractors when the backend is unreachable so offline use still
 * works for vector PDFs and DOCX. Throws an Error whose message is the honest
 * user-facing reason when extraction is impossible.
 */
export async function extractResumeTextSmart(file: File): Promise<SmartExtraction> {
  // plain-text uploads never need the server round-trip
  if (/\.(txt|md|json)$/i.test(file.name)) {
    return { text: await file.text(), engine: 'plain-text' };
  }
  try {
    const bytes = await file.arrayBuffer();
    let bin = '';
    const view = new Uint8Array(bytes);
    const CHUNK = 8192;
    for (let i = 0; i < view.length; i += CHUNK) {
      bin += String.fromCharCode(...view.subarray(i, i + CHUNK));
    }
    const res = await fetch('/api/resume/extract-text', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileName: file.name, base64: btoa(bin), textOnly: true }),
    });
    const json = await res.json().catch(() => null);
    if (json && json.ok && typeof json.text === 'string') {
      const warnings = Array.isArray(json.warnings)
        ? json.warnings
            .filter((warning: unknown): warning is SmartExtractionWarning => (
              typeof warning === 'object' && warning != null &&
              typeof (warning as SmartExtractionWarning).code === 'string' &&
              typeof (warning as SmartExtractionWarning).message === 'string'
            ))
        : [];
      return {
        text: json.text,
        engine: String(json.engine ?? 'server'),
        injectionMarkers: json.injectionMarkers,
        ocrConfidence: typeof json.ocrConfidence === 'number' ? json.ocrConfidence : undefined,
        warnings,
      };
    }
    if (json && json.ok === false && typeof json.error === 'string' && res.status !== 404) {
      // honest typed failure — scanned-image guidance, size guard, corruption — surface it verbatim
      throw new Error(json.error);
    }
  } catch (err) {
    if (err instanceof Error && !/fetch|network|Failed to fetch/i.test(err.message)) throw err;
    // network failure — fall through to client extraction
  }
  // offline resilience: vector PDFs and DOCX still extract entirely in-browser
  if (/\.(png|jpe?g|webp)$/i.test(file.name)) {
    throw new Error('OCR needs the resume-scan backend running — start the app and try again');
  }
  return { text: await extractResumeText(file), engine: 'client-fallback' };
}
