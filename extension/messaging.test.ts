// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from 'vitest';

// fixture-verified detection: the extraction must surface the chip on a
// recruiter-shaped thread and stay silent on non-recruiter content — silent
// degradation is the contract (#226), never wrong chips.

const THREAD_HTML = `
<main><div class="msg-conversation-container">
  <div class="msg-thread__link-to-profile"><span>Priya Sharma</span></div>
  <div class="msg-entity-lockup__entity-subtitle">Senior Recruiter at Tieto</div>
  <ul><li class="msg-s-message-list__event">
    <div class="msg-s-event-listitem__body">Hi, your profile looks strong for a Principal Architect role we are hiring for — are you open to discussing?</div>
    <time datetime="2026-12-30T10:00:00Z">1d</time>
  </li></ul>
</div></main>`;

const NON_RECRUITER_HTML = `
<main><div class="msg-conversation-container">
  <div class="msg-thread__link-to-profile"><span>Old Colleague</span></div>
  <ul><li class="msg-s-message-list__event">
    <div class="msg-s-event-listitem__body">long time no see — how is the family?</div>
  </li></ul>
</div></main>`;

async function loadWith(html: string) {
  document.body.innerHTML = html;
  // re-run the iife fresh per test
  delete (window as any).__orbitMessagingLoaded;
  document.getElementById('orbit-messaging-chip')?.remove();
  vi.resetModules();
  await import('./messaging.js');
  await new Promise((r) => setTimeout(r, 30));
}

describe('linkedin messaging companion', () => {
  beforeEach(() => {
    delete (window as any).__orbitMessagingLoaded;
  });

  it('renders log+draft actions on recruiter-shaped threads with the thread facts in the url', async () => {
    await loadWith(THREAD_HTML);
    const chip = document.getElementById('orbit-messaging-chip');
    expect(chip).toBeTruthy();
    const links = [...chip!.querySelectorAll('a')].map((a) => a.href);
    const log = links.find((h) => h.includes('logThread='));
    expect(log).toBeTruthy();
    const payload = JSON.parse(decodeURIComponent(escape(atob(log!.split('logThread=')[1].replace(/-/g, '+').replace(/_/g, '/')))));
    expect(payload.recruiterName).toBe('Priya Sharma');
    expect(payload.company).toBe('Tieto');
    expect(payload.channel).toBe('linkedin');
    // the stamp must be the message's own datetime — clamping to click-time
    // would start a days-old thread's decay clock fresh
    expect(payload.lastInboundAt).toBe('2026-12-30T10:00:00Z');
    const reply = links.find((h) => h.includes('mode=ai-editor'));
    expect(reply).toBeTruthy();
    expect(decodeURIComponent(reply!)).toContain('screening reply');
  });

  it('stays silent on non-recruiter conversations — no false positives', async () => {
    await loadWith(NON_RECRUITER_HTML);
    expect(document.getElementById('orbit-messaging-chip')).toBeNull();
  });

  it('stays silent when the latest message is the user\'s own reply', async () => {
    await loadWith(`
      <main><div class="msg-conversation-container">
        <div class="msg-thread__link-to-profile"><span>Priya Sharma</span></div>
        <ul><li class="msg-s-message-list__event msg-s-message-list__event--me">
          <div class="msg-s-event-listitem__body">Thanks — yes, I am interested in the role, happy to discuss.</div>
        </li></ul>
      </div></main>`);
    expect(document.getElementById('orbit-messaging-chip')).toBeNull();
  });

  it('stays silent when the dom shape is unrecognizable — degradation contract', async () => {
    await loadWith('<main><div>completely unrelated markup</div></main>');
    expect(document.getElementById('orbit-messaging-chip')).toBeNull();
  });
});
