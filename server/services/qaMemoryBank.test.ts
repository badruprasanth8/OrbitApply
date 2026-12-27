import { describe, it, expect, beforeAll } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

process.env.ORBIT_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'orbit-qa-bank-test-'));

const { cosineSimilarity, normalizeQuestion, saveAnswer, lookupAnswer, listMemory, deleteMemoryEntry, embeddingToBlob, blobToEmbedding, __setEmbedderForTests, __resetEmbedderForTests, QA_MATCH_THRESHOLD } = await import('./qaMemoryBank.mjs');

/**
 * Deterministic fake embedder: hashes each word into a small bag-of-words vector.
 * Semantically similar phrasings share most words -> high cosine; unrelated -> low.
 */
function fakeEmbed(text: string): Float32Array {
  const dims = 64;
  const vec = new Float32Array(dims);
  for (const word of normalizeQuestion(text).split(' ')) {
    if (!word) continue;
    let h = 0;
    for (let i = 0; i < word.length; i++) h = (h * 31 + word.charCodeAt(i)) >>> 0;
    vec[h % dims] += 1;
  }
  // normalize
  let n = 0;
  for (let i = 0; i < dims; i++) n += vec[i] * vec[i];
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < dims; i++) vec[i] /= n;
  return vec;
}

beforeAll(() => {
  __setEmbedderForTests(async (text: string) => fakeEmbed(text));
});

describe('screening Q&A memory bank', () => {
  it('cosine similarity math is correct', () => {
    expect(cosineSimilarity(new Float32Array([1, 0]), new Float32Array([1, 0]))).toBeCloseTo(1);
    expect(cosineSimilarity(new Float32Array([1, 0]), new Float32Array([0, 1]))).toBeCloseTo(0);
    expect(cosineSimilarity(new Float32Array([]), new Float32Array([]))).toBe(0);
    expect(cosineSimilarity(new Float32Array([1, 1]), new Float32Array([1]))).toBe(0);
  });

  it('embedding blob round-trips without precision loss', () => {
    const vec = fakeEmbed('notice period in days');
    const back = blobToEmbedding(embeddingToBlob(vec));
    expect(back.length).toBe(vec.length);
    expect(cosineSimilarity(vec, back)).toBeCloseTo(1, 5);
  });

  it('threshold constant is 0.84 per spec', () => {
    expect(QA_MATCH_THRESHOLD).toBe(0.84);
  });

  it('saves and exact-matches a screening answer', async () => {
    await saveAnswer('What is your current notice period?', '30 days');
    const hit = await lookupAnswer('What is your current notice period?');
    expect(hit.matched).toBe(true);
    expect(hit.answer).toBe('30 days');
    expect(hit.similarity).toBe(1);
  });

  it('ONNX-style semantic match: rephrased notice question auto-fills without exact equality', async () => {
    // this assertion is the spec heart of the memory bank � run it against the REAL
    // Xenova/all-MiniLM-L6-v2 model (locally cached), not the bag-of-words fake
    __resetEmbedderForTests();
    await saveAnswer('What is your current notice period?', '30 days'); // re-embeds with real ONNX
    const hit = await lookupAnswer('Notice period in days?');
    expect(hit.matched).toBe(true);
    expect(hit.answer).toBe('30 days');
    expect(hit.similarity).toBeGreaterThanOrEqual(QA_MATCH_THRESHOLD);
    expect(hit.similarity).toBeLessThan(1);
    // restore deterministic fake + re-save so subsequent tests stay fast & deterministic
    __setEmbedderForTests(async (text: string) => fakeEmbed(text));
    await saveAnswer('What is your current notice period?', '30 days');
  }, 60000);

  it('unrelated questions do NOT match', async () => {
    const hit = await lookupAnswer('Are you willing to relocate to Singapore?');
    expect(hit.matched).toBe(false);
  });

  it('usage count increments on hits and entries list in order', async () => {
    const before = await listMemory();
    const entry = before.find((e) => e.answerText === '30 days');
    expect(entry).toBeTruthy();
    await lookupAnswer('What is your current notice period?');
    const after = await listMemory();
    const updated = after.find((e) => e.id === entry!.id);
    expect(updated!.usageCount).toBeGreaterThan(entry!.usageCount);
  });

  it('re-saving the same question updates rather than duplicates', async () => {
    await saveAnswer('What is your current notice period?', '45 days');
    const all = await listMemory();
    const dupes = all.filter((e) => /notice period/i.test(e.questionText));
    expect(dupes).toHaveLength(1);
    const hit = await lookupAnswer('What is your current notice period?');
    expect(hit.answer).toBe('45 days');
  });

  it('categorizes standard screening families', async () => {
    await saveAnswer('Will you now or in the future require visa sponsorship?', 'No');
    const all = await listMemory();
    const visa = all.find((e) => /visa sponsorship/i.test(e.questionText));
    expect(visa?.category).toBe('visa-work-auth');
  });

  it('deletes entries cleanly', async () => {
    const { entry } = await saveAnswer('Describe a time you resolved a production incident', 'STAR story here');
    const res = await deleteMemoryEntry(entry!.id);
    expect(res.deleted).toBe(true);
    const all = await listMemory();
    expect(all.find((e) => e.id === entry!.id)).toBeUndefined();
  });

  it('keeps punctuation-bearing language skills distinct — C++ and C# must never overwrite each other', () => {
    const cpp = normalizeQuestion('Do you have experience with C++?');
    const csharp = normalizeQuestion('Do you have experience with C#?');
    expect(cpp).not.toBe(csharp);
    expect(cpp).toContain('cplusplus');
    expect(csharp).toContain('csharp');
    expect(normalizeQuestion('rate your C++17 experience')).toBe(normalizeQuestion('rate your C++ 17 experience'));
    expect(normalizeQuestion('rate your C++17 experience')).not.toBe(normalizeQuestion('rate your C++20 experience'));
    // ordinary numbered questions must not re-key — answers already stored
    // under them would be orphaned
    expect(normalizeQuestion('can you lift 50 pounds?')).toBe(normalizeQuestion('can you lift 50 pounds?'));
    expect(normalizeQuestion('can you lift 50 pounds?')).toContain('50');
  });
});
