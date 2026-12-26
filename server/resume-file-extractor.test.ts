import { describe, expect, it } from 'vitest';

const { assessOcrQuality, createOcrWorkerWithTimeout, isCorruptImageOcrError, extractTextFromFile, recognizeImageText, sniffType }: any = await import('./services/resumeFileExtractor.mjs');

describe('resume file extractor adversarial image handling', () => {
  it('sniffs WebP magic bytes as a supported image type', () => {
    const bytes = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')]);
    expect(sniffType('resume.webp', bytes).type).toBe('image-webp');
  });

  it('rejects corrupt WebP without crashing the API process', async () => {
    const corrupt = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP'), Buffer.alloc(24)]);
    const result = await extractTextFromFile({ fileName: 'corrupt.webp', bytes: corrupt });
    expect(result.ok).toBe(false);
    expect(result.code).toBe('corrupt-image');
    expect(result.error).toContain('valid PNG, JPG or WebP');
  });

  it('bounds OCR engine initialization instead of waiting indefinitely', async () => {
    await expect(createOcrWorkerWithTimeout(() => new Promise(() => {}), 20)).rejects.toThrow('initialization timed out');
  });

  it('keeps readable 20-99 character text found on a rotated pass', async () => {
    const fakeWorker = {
      recognize: async (_bytes: Buffer, options: any = {}) => ({
        data: options.rotateRadians === Math.PI / 2
          ? { text: 'Asha Rao — senior engineer', confidence: 91 }
          : { text: '', confidence: 0 },
      }),
    };
    const result = await recognizeImageText(fakeWorker, Buffer.from('image'));
    expect(result.text).toBe('Asha Rao — senior engineer');
    expect(result.confidence).toBe(91);
  });

  it('uses physically expanded quarter-turns when image rotation support is available', async () => {
    const fullText = 'Maya Chen Senior Product Engineer TypeScript '.repeat(20);
    const fakeWorker = {
      recognize: async (bytes: Buffer, options: any = {}) => ({
        data: bytes.toString() === 'physically-rotated'
          ? { text: fullText, confidence: 94 }
          : { text: 'sideways noise', confidence: 41 },
      }),
    };
    const result = await recognizeImageText(fakeWorker, Buffer.from('image'), {
      normalizeImageOrientation: async () => null,
      rotateImageForOcr: async (_bytes: Buffer, degrees: number) => degrees === 90 ? Buffer.from('physically-rotated') : null,
    });
    expect(result.text).toBe(fullText.trim());
    expect(result.confidence).toBe(94);
  });

  it('normalizes EXIF orientation before trying quarter-turn fallbacks', async () => {
    const fullText = 'Maya Chen Senior Product Engineer TypeScript '.repeat(20);
    const fakeWorker = {
      recognize: async (bytes: Buffer) => ({
        data: bytes.toString() === 'oriented'
          ? { text: fullText, confidence: 92 }
          : { text: 'sideways noise', confidence: 39 },
      }),
    };
    const result = await recognizeImageText(fakeWorker, Buffer.from('image'), {
      normalizeImageOrientation: async () => Buffer.from('oriented'),
      rotateImageForOcr: async () => null,
    });
    expect(result.text).toBe(fullText.trim());
    expect(result.confidence).toBe(92);
  });

  it('classifies truncated-image runtime aborts as clean corruption guidance', () => {
    expect(isCorruptImageOcrError('RuntimeError: Aborted(-1). Build with -sASSERTIONS for more info.')).toBe(true);
    expect(isCorruptImageOcrError('worker initialization timed out')).toBe(false);
  });

  it('rejects degraded OCR output instead of silently parsing garbage', () => {
    const result = assessOcrQuality('E x . HS SH Baorp broken scan noise', 31);
    expect(result.ok).toBe(false);
    expect(result.code).toBe('ocr-low-confidence');
    expect(result.error).toContain('too degraded');
  });

  it('warns for marginal OCR while preserving usable extracted text', () => {
    const result = assessOcrQuality('Maya Chen Senior Product Engineer TypeScript', 58);
    expect(result.ok).toBe(true);
    expect(result.warnings[0].code).toBe('ocr-low-confidence');
    expect(result.warnings[0].message).toContain('review extracted fields');
  });

  it('names WebP in the unsupported-type guidance', async () => {
    const result = await extractTextFromFile({ fileName: 'fake.pdf', bytes: Buffer.from('<html>not a document</html>') });
    expect(result.ok).toBe(false);
    expect(result.code).toBe('unsupported-type');
    expect(result.error).toContain('WebP');
  });
});
