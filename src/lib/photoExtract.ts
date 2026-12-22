/**
 * Best-effort embedded headshot extraction from uploaded resume binaries.
 * - .docx: DOCX is a ZIP — scans local file headers for word/media/image*.jpeg|png,
 *   inflating deflated entries with DecompressionStream when needed.
 * - .pdf: scans for DCTDecode (JPEG) image streams and pulls the raw bytes.
 * Returns a base64 data URL or null — callers fall back to the initials monogram.
 */

function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function looksLikeImage(bytes: Uint8Array): 'image/jpeg' | 'image/png' | null {
  if (bytes.length > 100 && bytes[0] === 0xff && bytes[1] === 0xd8) return 'image/jpeg';
  if (bytes.length > 100 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'image/png';
  return null;
}

async function inflateRaw(bytes: Uint8Array): Promise<Uint8Array | null> {
  try {
    const ds = new DecompressionStream('deflate-raw');
    const stream = new Blob([bytes.buffer as ArrayBuffer]).stream().pipeThrough(ds);
    const buf = await new Response(stream).arrayBuffer();
    return new Uint8Array(buf);
  } catch {
    return null;
  }
}

/** Minimal ZIP local-file-header scan — no central directory needed for simple docx media. */
async function extractDocxPhoto(buf: ArrayBuffer): Promise<string | null> {
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);
  let pos = 0;
  while (pos + 30 < bytes.length) {
    if (view.getUint32(pos, true) !== 0x04034b50) {
      pos++;
      continue;
    }
    const compression = view.getUint16(pos + 8, true);
    const compressedSize = view.getUint32(pos + 18, true);
    const nameLen = view.getUint16(pos + 26, true);
    const extraLen = view.getUint16(pos + 28, true);
    const name = new TextDecoder().decode(bytes.subarray(pos + 30, pos + 30 + nameLen));
    const dataStart = pos + 30 + nameLen + extraLen;
    if (/word\/media\/image\d*\.(jpe?g|png)$/i.test(name) && compressedSize > 0 && dataStart + compressedSize <= bytes.length) {
      const raw = bytes.subarray(dataStart, dataStart + compressedSize);
      let imageBytes: Uint8Array | null = null;
      if (compression === 0) imageBytes = raw;
      else if (compression === 8) imageBytes = await inflateRaw(raw);
      if (imageBytes) {
        const mime = looksLikeImage(imageBytes);
        if (mime) return `data:${mime};base64,${bytesToBase64(imageBytes)}`;
      }
    }
    pos = dataStart + Math.max(1, compressedSize);
  }
  return null;
}

/** Scans PDF bytes for the first JPEG image stream large enough to be a headshot. */
function extractPdfPhoto(buf: ArrayBuffer): string | null {
  const bytes = new Uint8Array(buf);
  const text = new TextDecoder('latin1').decode(bytes);
  let idx = 0;
  while ((idx = text.indexOf('/DCTDecode', idx)) !== -1) {
    const streamIdx = text.indexOf('stream', idx);
    if (streamIdx === -1 || streamIdx - idx > 2000) {
      idx += 10;
      continue;
    }
    // stream data starts after 'stream\r?\n'
    let dataStart = streamIdx + 6;
    if (text[dataStart] === '\r') dataStart++;
    if (text[dataStart] === '\n') dataStart++;
    const endIdx = text.indexOf('endstream', dataStart);
    if (endIdx === -1) {
      idx += 10;
      continue;
    }
    const len = endIdx - dataStart - 1;
    if (len > 2000 && len < 5_000_000) {
      const imageBytes = bytes.subarray(dataStart, dataStart + len);
      if (looksLikeImage(imageBytes) === 'image/jpeg') {
        return `data:image/jpeg;base64,${bytesToBase64(imageBytes)}`;
      }
    }
    idx = endIdx + 9;
  }
  return null;
}

/**
 * Extracts an embedded headshot photo from a .docx or .pdf resume binary.
 * Best-effort — returns null when no usable image is embedded.
 */
export async function extractEmbeddedPhoto(file: File): Promise<string | null> {
  try {
    const buf = await file.arrayBuffer();
    if (/\.docx$/i.test(file.name)) return await extractDocxPhoto(buf);
    if (/\.pdf$/i.test(file.name)) return extractPdfPhoto(buf);
    return null;
  } catch {
    return null;
  }
}
