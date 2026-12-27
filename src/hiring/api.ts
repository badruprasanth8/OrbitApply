import type { HiringStatus } from './types';

export async function hiringRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const response = await fetch(`/api/hiring${path}`, { ...init, headers });
  const contentType = response.headers.get('content-type') ?? '';
  const result = contentType.includes('application/json') ? await response.json() : await response.text();
  if (!response.ok) {
    const message = typeof result === 'object' && result && 'error' in result
      ? String((result as { error: unknown }).error)
      : `API ${response.status}`;
    throw new Error(message);
  }
  return result as T;
}

export function hiringJson(method: string, value?: unknown): RequestInit {
  return {
    method,
    ...(value === undefined ? {} : { body: JSON.stringify(value) }),
  };
}

export async function getHiringStatus(): Promise<HiringStatus> {
  return hiringRequest<HiringStatus>('/status');
}

export async function downloadHiringCsv(path: string, filename: string): Promise<void> {
  const response = await fetch(`/api/hiring${path}`);
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    throw new Error(result?.error ?? `API ${response.status}`);
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
