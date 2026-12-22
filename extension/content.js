// OrbitApply Copilot — content script.
// Runs INSIDE the user's own browser tab on supported ATS application pages.
// No automation framework, no remote control — this is the user's own session,
// which is exactly why portals treat it as human. The user clicks the floating
// button, fields fill, the user reviews and submits themselves. Always.

(() => {
  if (window.__orbitCopilotLoaded) return;
  window.__orbitCopilotLoaded = true;

  // ---- field classification engine — ported verbatim from the proven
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
      coverLetter: profile?.summary ?? '',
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

  // ---- the fill pass ----
  async function fillForm(profile, onProgress) {
    const filled = [];
    const inputs = [...document.querySelectorAll('input, textarea')].filter(isVisible);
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

    // selects — match by fuzzy option text
    for (const sel of [...document.querySelectorAll('select')].filter(isVisible)) {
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
  // file paths, but they CAN construct a File and assign input.files — the same
  // mechanism drag-and-drop uses, and the only correct in-browser way. ----
  function base64ToFile(base64, fileName) {
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new File([bytes], fileName, { type: 'application/pdf' });
  }

  async function attachResume() {
    const res = await chrome.runtime.sendMessage({ type: 'orbit-get-resume' });
    if (!res?.ok || !res.base64) return { ok: false, error: res?.error ?? 'resume unavailable' };
    const fileInputs = [...document.querySelectorAll('input[type="file"]')];
    if (fileInputs.length === 0) return { ok: false, error: 'no upload field on this page' };
    const file = base64ToFile(res.base64, res.fileName ?? 'Resume.pdf');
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

  // ---- floating copilot button ----
  function formPresent() {
    return [...document.querySelectorAll('input[type="email"], input[name*="email" i], input[id*="email" i]')].some(isVisible)
      || [...document.querySelectorAll('input[type="file"]')].length > 0;
  }

  function mountButton() {
    if (document.getElementById('orbit-copilot-fab') || !formPresent()) return;
    const fab = document.createElement('div');
    fab.id = 'orbit-copilot-fab';
    fab.innerHTML = `
      <div class="orbit-fab-main">
        <span class="orbit-fab-logo">O</span>
        <span class="orbit-fab-label">Fill with OrbitApply</span>
      </div>
      <div class="orbit-fab-status" style="display:none"></div>`;
    document.body.appendChild(fab);

    fab.querySelector('.orbit-fab-main').addEventListener('click', async () => {
      const status = fab.querySelector('.orbit-fab-status');
      const label = fab.querySelector('.orbit-fab-label');
      status.style.display = 'block';

      const auth = await chrome.runtime.sendMessage({ type: 'orbit-status' });
      if (!auth?.paired) {
        label.textContent = 'Not paired';
        status.textContent = 'Open the extension popup and pair with your dashboard first.';
        return;
      }

      label.textContent = 'Filling…';
      const profileRes = await chrome.runtime.sendMessage({ type: 'orbit-get-profile' });
      if (!profileRes?.ok) {
        label.textContent = 'Fill with OrbitApply';
        status.textContent = profileRes?.error ?? 'Could not load profile';
        return;
      }

      const keys = [];
      const filled = await fillForm(profileRes.profile, (key) => {
        keys.push(key);
        label.textContent = `Filling… ${keys.length}`;
      });
      const resume = await attachResume();

      const parts = [];
      if (filled.length > 0) parts.push(filled.length + ' fields filled');
      if (resume.ok) parts.push('resume attached');
      label.textContent = parts.length > 0 ? 'Done — review & submit' : 'Nothing matched';
      status.textContent = [
        parts.join(' · ') || 'No empty fields matched your profile.',
        resume.ok ? '' : (resume.error && filled.length > 0 ? 'Resume: ' + resume.error + ' — attach manually.' : ''),
        'You click submit — always.',
      ].filter(Boolean).join(' ');
      fab.classList.add('orbit-fab-done');

      chrome.runtime.sendMessage({
        type: 'orbit-fill-report',
        url: location.href,
        fieldsFilled: filled,
      });
    });
  }

  // watch for SPA-rendered forms appearing after initial load
  const observer = new MutationObserver(() => mountButton());
  observer.observe(document.documentElement, { childList: true, subtree: true });
  mountButton();
})();
