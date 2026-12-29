// async extraction jobs: llm inference on shared hardware outruns the edge
// proxy's origin ceiling, so the endpoints answer in seconds with a job id
// and the result arrives by polling — no proxy timeout can bite a request
// that already answered.
export async function pollExtractionJob(jobId: string, budgetMs = 240_000): Promise<{ ok: boolean; profile?: Record<string, unknown>; error?: string; [k: string]: unknown }> {
  const started = Date.now();
  for (;;) {
    if (Date.now() - started > budgetMs) return { ok: false, error: 'extraction timed out — the model queue is overloaded, deterministic parsing was used instead' };
    await new Promise((r) => setTimeout(r, 2500));
    try {
      const res = await fetch(`/api/resume/extraction-job/${jobId}`);
      const out = await res.json().catch(() => null);
      if (!out) continue;
      if (out.status === 'pending') continue;
      return out;
    } catch {
      // transient network blips must not kill a multi-minute wait
    }
  }
}
