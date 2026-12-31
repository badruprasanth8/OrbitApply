/**
 * Deep-link capture — parses `?mode=ai-editor&cat=X&prompt=Y` ONCE at module
 * load (before any React effect ordering can matter) and immediately scrubs
 * the URL so a refresh never re-fires a stale prompt. Both App (mode
 * navigation) and OrbitAiChatTab (category + composer prefill) read from the
 * captured snapshot.
 *
 * Source: the docs portal's "Try in AI Editor →" buttons (GET /docs).
 */
export interface OrbitDeepLink {
  persona: string | null;
  mode: string | null;
  cat: string | null;
  prompt: string | null;
  /** base64url-encoded JSON thread payload from the browser extension's
   * linkedin-messaging "Log thread" action — decoded by the consumer, never
   * here: capture must stay synchronous and total */
  logThread: string | null;
}

function capture(): OrbitDeepLink {
  if (typeof window === 'undefined') return { persona: null, mode: null, cat: null, prompt: null, logThread: null };
  const params = new URLSearchParams(window.location.search);
  const rawMode = params.get('mode');
  const link = {
    persona: params.get('persona'),
    mode: rawMode === 'orbitai' ? 'ai-editor' : rawMode,
    cat: params.get('cat'),
    prompt: params.get('prompt'),
    logThread: params.get('logThread'),
  };
  if (link.persona || link.mode || link.cat || link.prompt || link.logThread) {
    // Scrub only the consumed keys — unrelated params (e.g. the hiring workspace's
    // ?page= deep link) must survive or they can never reach their reader.
    for (const key of ['persona', 'mode', 'cat', 'prompt', 'logThread']) params.delete(key);
    const rest = params.toString();
    window.history.replaceState({}, '', rest ? `${window.location.pathname}?${rest}` : window.location.pathname);
  }
  return link;
}

export const deepLink: OrbitDeepLink = capture();
