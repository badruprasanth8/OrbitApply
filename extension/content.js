// OrbitApply Copilot â€” content script.
// Runs INSIDE the user's own browser tab on supported ATS application pages.
// No automation framework, no remote control â€” this is the user's own session,
// which is exactly why portals treat it as human. The user clicks the floating
// button, fields fill, the user reviews and submits themselves. Always.

(() => {
  if (window.__orbitCopilotLoaded) return;
  window.__orbitCopilotLoaded = true;

  // ---- field classification engine â€” ported verbatim from the proven
  // server-side executor (server/automation/localExecutor.mjs) ----
  const FIELD_RULES = [
    { key: 'firstName', re: /first[ _-]?name|given[ _-]?name/i },
    { key: 'lastName', re: /last[ _-]?name|surname|family[ _-]?name/i },
    { key: 'fullName', re: /full[ _-]?name|^name$|your name|candidate name/i },
    { key: 'email', re: /e[ _-]?mail|email address/i },
    { key: 'phone', re: /phone|mobile|telephone|contact number/i },
    { key: 'location', re: /location|city|current city|where are you based|address/i },
    { key: 'linkedin', re: /linkedin/i },
    { key: 'portfolio', re: /portfolio|website|github/i },
    { key: 'currentCompany', re: /current company|employer|organization|organisation/i },
    { key: 'noticePeriod', re: /notice period|when can you (start|join)|earliest start|availability/i },
    { key: 'expectedCtc', re: /expected (ctc|salary|compensation)|salary expectation|desired salary/i },
    { key: 'currentCtc', re: /current (ctc|salary|compensation)/i },
    { key: 'yearsExperience', re: /years? of experience|experience \(years\)|total experience/i },
    { key: 'coverLetter', re: /cover ?letter|cover note|why (are you|do you want)|additional information|message to (hiring|recruiter)/i },
    { key: 'workAuth', re: /work authori[sz]ation|visa|eligible to work|right to work/i },
    { key: 'education', re: /college|university|education|degree|school/i },
  ];

  function splitName(fullName) {
    const parts = String(fullName ?? '').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return { first: '', last: '' };
    if (parts.length === 1) return { first: parts[0], last: parts[0] };
    return { first: parts[0], last: parts.slice(1).join(' ') };
  }

  function classifyField({ name, id, placeholder, label, type }) {
    const hay = [label, name, id, placeholder].filter(Boolean).join(' ');
    if (!hay.trim()) return type === 'email' ? 'email' : type === 'tel' ? 'phone' : null;
    for (const rule of FIELD_RULES) {
      if (rule.re.test(hay)) return rule.key;
    }
    if (type === 'email') return 'email';
    if (type === 'tel') return 'phone';
    return null;
  }

  function valueForField(key, profile) {
    const { first, last } = splitName(profile?.fullName);
    const exp0 = Array.isArray(profile?.experience) && profile.experience.length > 0 ? profile.experience[0] : null;
    const map = {
      firstName: first,
      lastName: last,
      fullName: profile?.fullName ?? '',
      email: profile?.email ?? '',
      phone: profile?.phone ?? '',
      location: profile?.location ?? '',
      linkedin: profile?.linkedInUrl ?? '',
      portfolio: profile?.portfolioUrl ?? '',
      currentCompany: exp0?.company ?? '',
      noticePeriod: profile?.noticePeriod ?? '',
      expectedCtc: profile?.expectedCtc ?? '',
      currentCtc: profile?.currentCtc ?? '',
      yearsExperience: profile?.yearsExperience ? String(profile.yearsExperience) : '',
      coverLetter: profile?.__coverNote || (profile?.summary ?? ''),
      workAuth: profile?.workAuthorization ?? '',
      education: (() => {
        const raw = String(profile?.education ?? '');
        const firstSeg = raw.split(';')[0] ?? '';
        const parts = firstSeg.split(',').map((s) => s.trim()).filter(Boolean);
        return parts.find((s) => /college|university|institute|school/i.test(s)) ?? parts[1] ?? firstSeg.trim();
      })(),
    };
    return map[key] ?? '';
  }

  // ---- framework-safe value setting: native setter + real events, so
  // React/Angular-controlled inputs register the change as user input ----
  function setNativeValue(el, value) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
    if (descriptor?.set) descriptor.set.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('blur', { bubbles: true }));
  }

  function labelFor(input) {
    if (input.id) {
      const byFor = document.querySelector(`label[for="${CSS.escape(input.id)}"]`);
      if (byFor) return byFor.innerText ?? '';
    }
    const wrapping = input.closest('label');
    if (wrapping) return wrapping.innerText ?? '';
    // Lever/Greenhouse pattern: label is a sibling within the field container
    const container = input.closest('.field, .form-field, li, [class*="field"], [class*="question"]');
    const inner = container?.querySelector('label');
    if (inner) return inner.innerText ?? '';
    const prev = input.previousElementSibling;
    if (prev && /label|span|div/i.test(prev.tagName)) return prev.innerText ?? '';
    return '';
  }

  function isVisible(el) {
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  }

  // ---- shadow-DOM traversal: Workday and friends hide inputs inside open
  // shadow roots â€” querySelectorAll never sees them. Walk recursively. ----
  function deepQueryAll(selector, root = document) {
    const out = [...root.querySelectorAll(selector)];
    const walkers = [...root.querySelectorAll('*')];
    for (const el of walkers) {
      if (el.shadowRoot) out.push(...deepQueryAll(selector, el.shadowRoot));
    }
    return out;
  }

  // ---- the fill pass ----
  async function fillForm(profile, onProgress) {
    const filled = [];
    const inputs = deepQueryAll('input, textarea').filter(isVisible);
    for (const input of inputs) {
      const type = (input.getAttribute('type') ?? 'text').toLowerCase();
      if (['hidden', 'submit', 'button', 'checkbox', 'radio', 'file', 'password', 'image'].includes(type)) continue;
      if (input.value && input.value.trim().length > 0) continue; // never overwrite truth
      const key = classifyField({
        name: input.getAttribute('name') ?? '',
        id: input.getAttribute('id') ?? '',
        placeholder: input.getAttribute('placeholder') ?? '',
        label: labelFor(input),
        type,
      });
      if (!key) continue;
      const value = valueForField(key, profile);
      if (!value) continue;
      input.scrollIntoView({ block: 'center', behavior: 'instant' });
      input.focus();
      await new Promise((r) => setTimeout(r, 60 + Math.random() * 120)); // human rhythm
      setNativeValue(input, value);
      input.classList.add('orbit-copilot-filled');
      filled.push(key);
      onProgress?.(key);
    }

    // selects â€” match by fuzzy option text
    for (const sel of [...deepQueryAll('select')].filter(isVisible)) {
      if (sel.value && sel.value.trim().length > 0 && !/select|choose/i.test(sel.selectedOptions?.[0]?.innerText ?? '')) continue;
      const key = classifyField({
        name: sel.getAttribute('name') ?? '',
        id: sel.getAttribute('id') ?? '',
        placeholder: '',
        label: labelFor(sel),
        type: 'select',
      });
      if (!key) continue;
      const wanted = valueForField(key, profile);
      if (!wanted) continue;
      const options = [...sel.options];
      const match = options.find((o) => wanted.toLowerCase().includes(o.text.trim().toLowerCase()) && o.text.trim().length > 1)
        ?? options.find((o) => o.text.trim().toLowerCase().includes(wanted.toLowerCase().slice(0, 8)));
      if (match) {
        sel.value = match.value;
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        sel.classList.add('orbit-copilot-filled');
        filled.push('select:' + key);
      }
    }
    return filled;
  }

  // ---- resume upload: the DataTransfer technique. Content scripts cannot use
  // file paths, but they CAN construct a File and assign input.files â€” the same
  // mechanism drag-and-drop uses, and the only correct in-browser way. ----
  function base64ToFile(base64, fileName) {
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new File([bytes], fileName, { type: 'application/pdf' });
  }

  async function attachResume(prepared) {
    const res = prepared?.pdfBase64 ? prepared : await chrome.runtime.sendMessage({ type: 'orbit-get-resume' });
    const b64 = prepared?.pdfBase64 ?? res?.base64;
    const fileName = prepared?.fileName ?? res?.fileName ?? 'Resume.pdf';
    if (!b64) return { ok: false, error: res?.error ?? 'resume unavailable' };
    const fileInputs = [...deepQueryAll('input[type="file"]')];
    if (fileInputs.length === 0) return { ok: false, error: 'no upload field on this page' };
    const file = base64ToFile(b64, fileName);
    const dt = new DataTransfer();
    dt.items.add(file);
    for (const fi of fileInputs) {
      try {
        fi.files = dt.files;
        fi.dispatchEvent(new Event('change', { bubbles: true }));
        fi.closest('div')?.classList?.add('orbit-copilot-filled');
        return { ok: true, fileName: res.fileName };
      } catch { /* try next input */ }
    }
    return { ok: false, error: 'upload field rejected the file' };
  }

  // ---- job description extraction: read what the page shows about the role.
  // ATS posting pages carry the JD in predictable containers; fall back to the
  // largest text block. The backend tailors against this â€” evidence in, truth out.
  function extractJobDescriptionText() {
    const selectors = [
      '.posting-page', '.posting', '#content', '.job-description', '#job-description',
      '[class*="jobDescription"]', '[class*="job-description"]', 'main', 'article',
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      const text = el?.innerText?.trim() ?? '';
      if (text.length > 200) return text.slice(0, 8000);
    }
    return (document.body.innerText ?? '').trim().slice(0, 8000);
  }

  // ---- company hint extraction: ATS pages carry the employer in predictable
  // places — og:site_name, known headline containers, or the page title tail ----
  function extractCompanyHint() {
    const og = document.querySelector('meta[property="og:site_name"]')?.getAttribute('content')?.trim();
    if (og && og.length > 1 && og.length < 60) return og;
    const selectors = ['.posting-company', '[class*="company-name"]', '[class*="companyName"]', '.posting-headline h2', 'header h2'];
    for (const sel of selectors) {
      const text = document.querySelector(sel)?.innerText?.trim() ?? '';
      if (text.length > 1 && text.length < 60 && !/apply|job/i.test(text)) return text;
    }
    // Lever titles are usually "Role at Company" or "Company — Role"
    const t = document.title;
    const atMatch = t.match(/\bat\s+([A-Z0-9][A-Za-z0-9&]{1,40})\s*$/);
    if (atMatch) return atMatch[1].trim();
    const dashMatch = t.match(/^([A-Z0-9][A-Za-z0-9&]{1,40})\s*[—–-]\s*/);
    if (dashMatch && !/jobs|careers|apply/i.test(dashMatch[1])) return dashMatch[1].trim();
    return '';
  }

  // ---- floating copilot button ----
  function formPresent() {
    return deepQueryAll('input[type="email"], input[name*="email" i], input[id*="email" i]').some(isVisible)
      || deepQueryAll('input[type="file"]').length > 0;
  }

  // ---- save-to-memory: when the user manually answers a novel screening
  // field we could not classify, offer an inline chip to remember it. ----
  function watchForMemoryCapture() {
    const inputs = deepQueryAll('input, textarea').filter(isVisible);
    for (const input of inputs) {
      if (input.__orbitMemoryWatched) continue;
      input.__orbitMemoryWatched = true;
      const type = (input.getAttribute('type') ?? 'text').toLowerCase();
      if (['hidden', 'submit', 'button', 'checkbox', 'radio', 'file', 'password', 'image'].includes(type)) continue;
      input.addEventListener('blur', () => {
        const value = input.value?.trim() ?? '';
        if (value.length < 2) return;
        const key = classifyField({
          name: input.getAttribute('name') ?? '',
          id: input.getAttribute('id') ?? '',
          placeholder: input.getAttribute('placeholder') ?? '',
          label: labelFor(input),
          type,
        });
        if (key) return; // already handled by the engine — memory is for NOVEL fields
        const label = labelFor(input).trim().replace(/\s+/g, ' ').slice(0, 200);
        if (label.length < 4) return;
        document.getElementById('orbit-memory-chip')?.remove();
        const chip = document.createElement('button');
        chip.id = 'orbit-memory-chip';
        chip.type = 'button';
        chip.className = 'orbit-memory-chip';
        chip.textContent = '+ Save to OrbitApply Memory';
        const rect = input.getBoundingClientRect();
        chip.style.position = 'absolute';
        chip.style.top = (window.scrollY + rect.bottom + 4) + 'px';
        chip.style.left = (window.scrollX + rect.left) + 'px';
        chip.style.zIndex = '2147483647';
        chip.addEventListener('click', async (ev) => {
          ev.preventDefault();
          chip.textContent = 'Saving…';
          const res = await chrome.runtime.sendMessage({ type: 'orbit-save-memory', question: label, answer: value });
          chip.textContent = res?.ok ? '✓ Remembered' : 'Save failed';
          setTimeout(() => chip.remove(), 1600);
        });
        document.body.appendChild(chip);
        setTimeout(() => { if (chip.isConnected) chip.remove(); }, 9000);
      });
    }
  }

  function mountButton() {
    if (document.getElementById('orbit-copilot-fab') || !formPresent()) return;
    const fab = document.createElement('div');
    fab.id = 'orbit-copilot-fab';
    fab.innerHTML = `
      <div class="orbit-fab-main" title="Drag to move · click to fill">
        <span class="orbit-fab-logo">O</span>
        <span class="orbit-fab-label">Fill with OrbitApply</span>
      </div>
      <button class="orbit-fab-applied" type="button" style="display:none">✓ Mark Applied</button>
      <button class="orbit-fab-close" type="button" title="Dismiss">×</button>
      <div class="orbit-fab-status" style="display:none"></div>`;
    document.body.appendChild(fab);

    fab.querySelector('.orbit-fab-close').addEventListener('click', (ev) => {
      ev.stopPropagation();
      fab.remove();
    });

    // draggable — press-and-move on the main area; a click without drag still fills
    let dragState = null;
    const main = fab.querySelector('.orbit-fab-main');
    main.addEventListener('pointerdown', (ev) => {
      dragState = { x: ev.clientX, y: ev.clientY, moved: false };
    });
    window.addEventListener('pointermove', (ev) => {
      if (!dragState) return;
      const dx = ev.clientX - dragState.x;
      const dy = ev.clientY - dragState.y;
      if (!dragState.moved && Math.abs(dx) + Math.abs(dy) < 6) return;
      dragState.moved = true;
      const rect = fab.getBoundingClientRect();
      fab.style.right = 'auto';
      fab.style.left = Math.max(0, Math.min(window.innerWidth - rect.width, rect.left + dx)) + 'px';
      fab.style.bottom = 'auto';
      fab.style.top = Math.max(0, Math.min(window.innerHeight - 40, rect.top + dy)) + 'px';
      dragState.x = ev.clientX;
      dragState.y = ev.clientY;
    });
    window.addEventListener('pointerup', () => {
      setTimeout(() => { dragState = null; }, 0);
    });

    let lastCoverNote = '';
    let preparedJobId = null;
    let lastCompany = '';

    main.addEventListener('click', async () => {
      if (dragState?.moved) return; // that was a drag, not a click
      const status = fab.querySelector('.orbit-fab-status');
      const label = fab.querySelector('.orbit-fab-label');
      status.style.display = 'block';

      const auth = await chrome.runtime.sendMessage({ type: 'orbit-status' });
      if (!auth?.paired) {
        label.textContent = auth?.online === false ? 'OrbitApply offline' : 'Not paired';
        status.textContent = auth?.online === false
          ? 'OrbitApply Desktop/Server offline — launch the app to sync.'
          : 'Open the extension popup and pair with your dashboard first.';
        return;
      }

      label.textContent = 'Tailoring…';
      chrome.runtime.sendMessage({ type: 'orbit-fill-report', url: location.href, fieldsFilled: [], phase: 'started' });
      const jdText = extractJobDescriptionText();
      const prepared = await chrome.runtime.sendMessage({
        type: 'orbit-prepare',
        jobUrl: location.href,
        jobTitle: document.title.slice(0, 120),
        company: (lastCompany = extractCompanyHint()),
        jdText,
      });
      let profile;
      let coverNote = '';
      let tailored = false;
      if (prepared?.ok && prepared.profile) {
        profile = prepared.profile;
        profile.__coverNote = prepared.coverNote ?? '';
        coverNote = prepared.coverNote ?? '';
        tailored = Boolean(prepared.tailored);
        preparedJobId = prepared.jobId ?? null;
        lastCoverNote = coverNote;
      } else {
        const profileRes = await chrome.runtime.sendMessage({ type: 'orbit-get-profile' });
        if (!profileRes?.ok) {
          label.textContent = 'Fill with OrbitApply';
          status.textContent = prepared?.error ?? profileRes?.error ?? 'Could not load profile';
          return;
        }
        profile = profileRes.profile;
      }

      label.textContent = 'Filling…';
      const keys = [];
      const filled = await fillForm(profile, (key) => {
        keys.push(key);
        label.textContent = `Filling… ${keys.length}`;
      });
      const resume = await attachResume(prepared?.ok ? prepared : null);
      watchForMemoryCapture();

      const parts = [];
      if (filled.length > 0) parts.push(filled.length + ' fields filled');
      if (resume.ok) parts.push(tailored ? 'tailored resume attached' : 'resume attached');
      label.textContent = parts.length > 0 ? 'Done — review & submit' : 'Nothing matched';
      status.textContent = [
        parts.join(' · ') || 'No empty fields matched your profile.',
        tailored && coverNote ? 'Cover note tailored to this exact job.' : '',
        resume.ok ? '' : (resume.error && filled.length > 0 ? 'Resume: ' + resume.error + ' — attach manually.' : ''),
        'You click submit — always.',
      ].filter(Boolean).join(' ');
      fab.classList.add('orbit-fab-done');
      if (filled.length > 0) fab.querySelector('.orbit-fab-applied').style.display = 'inline-block';

      chrome.runtime.sendMessage({
        type: 'orbit-fill-report',
        url: location.href,
        fieldsFilled: filled,
        jobId: preparedJobId,
      });
    });

    fab.querySelector('.orbit-fab-applied').addEventListener('click', async (ev) => {
      ev.stopPropagation();
      const btn = ev.currentTarget;
      btn.textContent = 'Recording…';
      const res = await chrome.runtime.sendMessage({
        type: 'orbit-confirm-submitted',
        jobUrl: location.href,
        jobTitle: document.title.slice(0, 120),
        coverNote: lastCoverNote,
        company: lastCompany,
      });
      if (res?.ok) {
        btn.textContent = '✓ Recorded in dashboard';
        btn.disabled = true;
        fab.classList.add('orbit-fab-recorded');
      } else {
        btn.textContent = res?.error ?? 'Record failed';
      }
    });
  }

  // watch for SPA-rendered forms appearing after initial load
  const observer = new MutationObserver(() => mountButton());
  observer.observe(document.documentElement, { childList: true, subtree: true });
  mountButton();
})();


