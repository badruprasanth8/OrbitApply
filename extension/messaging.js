// resume-scan — linkedin messaging companion (#226).
// Runs only on linkedin.com/messaging. Detects the open conversation and
// offers two one-click actions: "Log thread" (starts the anti-ghosting decay
// clock in the app) and "Draft reply" (carries the message into the copilot's
// screening-reply flow). Everything degrades silently: if linkedin's dom
// shape drifts the chip simply never appears — no false positives presented
// as fact, no breakage of the host page. Message content never leaves the
// machine except into the user's own local app tab, same local-first
// contract as everything else.

(() => {
  if (window.__orbitMessagingLoaded) return;
  window.__orbitMessagingLoaded = true;

  const BACKEND_BASE = 'http://127.0.0.1:4177';

  // recruiter-shaped content: role mentions, screening questions, interest
  // probes. presence decides whether the chip offers itself at all — the chip
  // never claims detection certainty, it is a convenience the user clicks.
  const RECRUITER_SIGNAL = /opportunit|position|role|hiring|recruiter|your profile|your background|interested in|notice period|ctc|compensation|interview|screening|hiring manager|open to|job opening|vacancy|candidate/i;

  const textOf = (el) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

  // --- extraction: every selector is a best-effort chain with silent fallback.
  // linkedin restructures often; a missed selector means no chip, never a
  // wrong chip. verified against the 2024-2025 messaging dom shape. ---
  function activeThreadRoot() {
    return document.querySelector('.msg-conversation-container')
      || document.querySelector('[class*="msg-conversation"]')
      || document.querySelector('main');
  }

  function threadHeaderName(root) {
    const cand = root.querySelector('.msg-thread__link-to-profile span')
      || root.querySelector('.msg-entity-lockup__entity-title')
      || root.querySelector('[class*="msg-thread"] h2')
      || root.querySelector('[class*="msg-thread"] h3')
      || document.querySelector('.msg-overlay-bubble-header__title span');
    const name = textOf(cand);
    // strip trailing pronouns/decorations linkedin appends
    return name.replace(/\s*\((she|he|they)[^)]*\)\s*$/i, '').slice(0, 120);
  }

  function threadHeadline(root) {
    const cand = root.querySelector('.msg-entity-lockup__entity-subtitle')
      || root.querySelector('[class*="msg-thread"] [class*="occupation"]')
      || root.querySelector('.msg-thread__headline');
    return textOf(cand).slice(0, 200);
  }

  function latestMessage(root) {
    // container-level matches only: inner elements like the body div carry
    // 'event' in their class too, so a loose selector returns nested elements
    // AFTER their container — items[last] was the body div, whose subtree has
    // no <time>, silently dropping the arrival stamp. filter to elements that
    // are not themselves contained in another match.
    const raw = [...root.querySelectorAll('.msg-s-message-list__event, li[class*="msg-s-message-list"] [class*="event"], .msg-s-event-listitem')];
    const items = raw.filter((el) => !raw.some((other) => other !== el && other.contains(el)));
    if (!items.length) return null;
    const last = items[items.length - 1];
    const body = last.querySelector('.msg-s-event-listitem__body, [class*="message-body"], p');
    const text = textOf(body ?? last).slice(0, 1500);
    const timeEl = last.querySelector('time');
    const stamp = timeEl?.getAttribute('datetime') || textOf(timeEl) || '';
    // own-reply suppression: after the user replies, the latest message is
    // theirs — offering 'log thread' would record their own reply as recruiter
    // inbound and corrupt the decay clock. linkedin marks own messages with
    // alignment/viewer modifiers; when any are detected the message is not
    // inbound. absence of markers means unknown — the chip is a click-target,
    // never a claim, so unknown still renders.
    const own = Boolean(last.closest('[class*="--me"], [class*="--own"], [class*="viewer"]')
      || last.querySelector('[class*="--me"], [class*="--own"]'));
    return { text, stamp, own };
  }

  // company best-effort: recruiter headlines read 'recruiter at X' / 'talent
  // acquisition @ X'. absence is honest — the panel lets the user fill it.
  function companyFromHeadline(headline) {
    const m = headline.match(/(?:at|@)\s+([A-Z][\w&.,' -]{1,60})/);
    return m ? m[1].replace(/[.,\s]+$/, '') : '';
  }

  function b64url(str) {
    return btoa(unescape(encodeURIComponent(str))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  let chip = null;
  function render() {
    const root = activeThreadRoot();
    const name = root ? threadHeaderName(root) : '';
    const latest = root ? latestMessage(root) : null;
    const recruiterish = latest && RECRUITER_SIGNAL.test(latest.text);

    if (!root || !name || !latest?.text || !recruiterish || latest.own) {
      if (chip) { chip.remove(); chip = null; }
      return;
    }

    const headline = threadHeadline(root);
    const payload = {
      recruiterName: name,
      company: companyFromHeadline(headline),
      channel: 'linkedin',
      // the stamp is whatever the dom yielded — often relative text ('2h'),
      // never fabricated: the app clamps unparseable values to now and the
      // panel always lets the user correct the arrival time
      lastInboundAt: latest.stamp,
      note: latest.text.slice(0, 500),
    };
    const logUrl = `${BACKEND_BASE}/?logThread=${b64url(JSON.stringify(payload))}`;
    const replyUrl = `${BACKEND_BASE}/?mode=ai-editor&cat=tailor&prompt=${encodeURIComponent('Draft my screening reply to this recruiter message:\n\n' + latest.text)}`;

    if (!chip) {
      chip = document.createElement('div');
      chip.id = 'orbit-messaging-chip';
      chip.style.cssText = 'position:fixed;bottom:24px;right:24px;z-index:9999;display:flex;gap:8px;font-family:inherit;';
      document.body.appendChild(chip);
    }
    if (chip.dataset.for === name + latest.text.length + latest.stamp) return; // unchanged thread state — the stamp is part of the identity: same-length consecutive messages must not freeze the arrival time
    chip.dataset.for = name + latest.text.length + latest.stamp;
    chip.innerHTML = '';
    const mk = (label, url, primary) => {
      const a = document.createElement('a');
      a.textContent = label;
      a.href = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.style.cssText = `padding:8px 14px;border-radius:20px;font-size:13px;font-weight:600;text-decoration:none;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.25);${primary ? 'background:#0a66c2;color:#fff;' : 'background:#fff;color:#0a66c2;border:1px solid #0a66c2;'}`;
      return a;
    };
    chip.appendChild(mk('Log thread', logUrl, false));
    chip.appendChild(mk('Draft reply in resume-scan', replyUrl, true));
  }

  // threads swap without reloads — observe rather than poll-only
  const observer = new MutationObserver(() => render());
  observer.observe(document.documentElement, { childList: true, subtree: true });
  render();
})();
