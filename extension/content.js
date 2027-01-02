// resume-scan Form Fill â€” content script.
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
    { key: 'fullName', re: /full[ _-]?name|\byour name\b|candidate name|\bname\b(?!.*\b(first|last|family|given|company|user|file|field|host|domain|user)\b)/i },
    { key: 'email', re: /e[ _-]?mail|email address/i },
    { key: 'phone', re: /phone|mobile|telephone|contact number/i },
    { key: 'location', re: /location|city|current city|where are you based|address/i },
    { key: 'linkedin', re: /linkedin/i },
    { key: 'portfolio', re: /portfolio|website|github/i },
    { key: 'currentCompany', re: /current company|\bemployer\b|organization|organisation|\bcompany\b(?!.*\b(name of|the|your current|website|size)\b)/i },
    // workday work-experience blocks ask job title + company separately — the
    // title field matched NOTHING for three consecutive validation rounds and
    // users hand-typed their own role every time
    { key: 'jobTitle', re: /job[ _-]?title|current (job[ _-]?)?title|\btitle\b(?!.*\b(job posting|position applied|page|document)\b)|position[ _-]?(title|name)|\byour role\b|current role/i },
    { key: 'noticePeriod', re: /notice period|when can you (start|join)|earliest start|availability/i },
    { key: 'expectedCtc', re: /expected (ctc|salary|compensation)|salary expectation|desired salary/i },
    { key: 'currentCtc', re: /current (ctc|salary|compensation)/i },
    { key: 'yearsExperience', re: /years? of experience|experience \(years\)|total experience/i },
    { key: 'coverLetter', re: /cover ?letter|cover note|why (are you|do you want)|additional information|message to (hiring|recruiter)/i },
    { key: 'workAuth', re: /work authori[sz]ation|eligible to work|right to work|legally authori[sz]ed/i },
    { key: 'education', re: /college|university|education|degree|school/i },
    { key: 'country', re: /\bcountry\b(?!.*(phone|dial|code|calling|authori|eligib|sponsor|visa|work in))/i },
  ];

  // country inference from the posting location: a Bangalore posting implies
  // India regardless of the portal's default. conservative — only fires on
  // recognizable city/country tokens, never guesses.
  const LOCATION_COUNTRY = [
    [/india|bangalore|bengaluru|hyderabad|mumbai|pune|chennai|gurgaon|gurugram|noida|delhi|kolkata|coimbatore|kochi|thiruvananthapuram/i, 'India'],
    [/united states|\busa\b|\bus\b|new york|san francisco|seattle|austin|boston|chicago|washington/i, 'United States'],
    [/united kingdom|\buk\b|london|manchester/i, 'United Kingdom'],
    [/germany|berlin|munich|frankfurt/i, 'Germany'],
    [/singapore/i, 'Singapore'],
    [/canada|toronto|vancouver|montreal/i, 'Canada'],
    [/australia|sydney|melbourne/i, 'Australia'],
    [/netherlands|amsterdam/i, 'Netherlands'],
    [/ireland|dublin/i, 'Ireland'],
  ];
  function countryForLocation(text) {
    const s = String(text ?? '');
    for (const [re, country] of LOCATION_COUNTRY) if (re.test(s)) return country;
    return '';
  }

  function canonicalLinkedIn(url) {
    const s = String(url ?? '').trim();
    if (!s) return '';
    // workday et al reject schemeless/no-www hosts. canonicalize conservatively:
    // only rewrite when it is recognizably a linkedin host at all.
    if (/linkedin\.com/i.test(s)) {
      const path = s.replace(/^https?:\/\//i, '').replace(/^(www\.)?linkedin\.com/i, '').replace(/\/+$/, '');
      return 'https://www.linkedin.com' + (path.startsWith('/') ? path : '/' + path);
    }
    return s;
  }

  function splitName(fullName) {
    const parts = String(fullName ?? '').trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return { first: '', last: '' };
    if (parts.length === 1) return { first: parts[0], last: parts[0] };
    return { first: parts[0], last: parts.slice(1).join(' ') };
  }

  // correctness over coverage: fields we have NO truthful data for must stay
  // empty — an empty field is a ten-second user task, a wrong field is a
  // corrupted application (dogfooding: postal code filled with a city string,
  // phone duplicated into the extension field, degree string in the GPA box).
  // demographic self-id fields are NEVER-fill by hard rule, above every other
  // consideration: legally sensitive, deeply personal, unverifiable from any
  // profile — and a wrong fill there is the worst class of harm this product
  // can do. dogfooded live: 'Whitefield, Bangalore' landed in a hispanic/latino
  // self-identification dropdown because 'location' vocabulary matched.
  const NEVER_FILL = /postal|zip[ _-]?code|pin[ _-]?code|\bextension\b|\bgpa\b|\bcgpa\b|percentage|\bgrade\b|\bscore\b|address\s*(line\s*)?2|hispanic|latino|latina|ethnicity|\brace\b|racial|veteran|disabilit|gender|pronouns?|sexual[ _-]?orientation|citizenship[ _-]?status|national[ _-]?origin/i;
  function classifyField({ name, id, placeholder, label, type }) {
    const hay = [label, name, id, placeholder].filter(Boolean).join(' ');
    if (!hay.trim()) return type === 'email' ? 'email' : type === 'tel' ? 'phone' : null;
    if (NEVER_FILL.test(hay)) return null;
    for (const rule of FIELD_RULES) {
      if (rule.re.test(hay)) return rule.key;
    }
    if (type === 'email') return 'email';
    if (type === 'tel') return 'phone';
    return null;
  }


  // ---- user-touched invariant: automation must never overwrite what a human
  // committed. setNativeValue and the dropdown automation flag their own
  // writes; genuine user input/change events (isTrusted, unflagged) mark the
  // control user-touched permanently for this page's life. dogfooded live:
  // a re-fill pass clobbered a manually-committed typeahead location with the
  // raw profile string — the correction silently died. ----
  let automationWriting = false;
  const userTouched = new WeakSet();
  document.addEventListener('input', (ev) => {
    if (!automationWriting && ev.isTrusted && ev.target instanceof HTMLElement) userTouched.add(ev.target);
  }, true);
  document.addEventListener('change', (ev) => {
    if (!automationWriting && ev.isTrusted && ev.target instanceof HTMLElement) userTouched.add(ev.target);
  }, true);
  // clicks on listbox options mark the owning combobox user-committed
  document.addEventListener('click', (ev) => {
    if (!ev.isTrusted) return;
    const opt = ev.target instanceof HTMLElement ? ev.target.closest('[role="option"], [role="listbox"] li') : null;
    if (!opt) return;
    document.querySelectorAll('[role="combobox"], button[aria-haspopup]').forEach((cb) => {
      if (cb.getAttribute('aria-expanded') === 'true' || cb.getAttribute('aria-controls')) userTouched.add(cb);
    });
  }, true);

  function valueForField(key, profile, ctx = {}) {
    const { first, last } = splitName(profile?.fullName);
    const exp0 = Array.isArray(profile?.experience) && profile.experience.length > 0 ? profile.experience[0] : null;
    const map = {
      firstName: first,
      lastName: last,
      fullName: profile?.fullName ?? '',
      email: profile?.email ?? '',
      phone: (() => {
        const raw = String(profile?.phone ?? '').trim();
        if (!raw) return '';
        // a form with a separate country-code control wants the national number —
        // filling '+91 ...' under a +91 dropdown double-prefixes and fails
        // validation (dogfooding: exactly this on workday).
        if (ctx.hasDialCodeField) return raw.replace(/^\+\d{1,3}[\s-]?/, '').trim();
        return raw;
      })(),
      location: profile?.location ?? '',
      linkedin: canonicalLinkedIn(profile?.linkedInUrl),
      portfolio: profile?.portfolioUrl ?? '',
      currentCompany: exp0?.company ?? '',
      jobTitle: exp0?.role ?? '',
      noticePeriod: profile?.noticePeriod ?? '',
      expectedCtc: profile?.expectedCtc ?? '',
      currentCtc: profile?.currentCtc ?? '',
      yearsExperience: profile?.yearsExperience ? String(profile.yearsExperience) : '',
      coverLetter: profile?.__coverNote ?? '',
      workAuth: profile?.workAuthorization ?? '',
      country: (() => {
        // the posting's geography wins over the portal's default — a Bangalore
        // role implies India even when workday preselects United States. the
        // profile's own location is the fallback, never the reverse: the user
        // is applying INTO the posting's jurisdiction.
        return countryForLocation(ctx.jobLocation) || countryForLocation(profile?.location) || '';
      })(),
      education: (() => {
        const raw = String(profile?.education ?? '');
        const firstSeg = raw.split(';')[0] ?? '';
        // segments are '·'-separated in extraction output — split on the outer
        // delimiter first or the degree string swallows the school name and
        // both end up concatenated in whatever field asks (dogfooding: the
        // degree+school blob landed in the school box AND the gpa box).
        const parts = firstSeg.split(/[·•]/).map((s) => s.trim()).filter(Boolean);
        const school = parts.find((s) => /college|university|institute|school/i.test(s));
        if (school) return school.replace(/,\s*(india)?\s*$/i, '').trim();
        return parts[1] ?? parts[0] ?? firstSeg.trim();
      })(),
    };
    return map[key] ?? '';
  }

  // ---- framework-safe value setting: native setter + real events, so
  // React/Angular-controlled inputs register the change as user input ----
  function setNativeValue(el, value) {
    automationWriting = true;
    // write-site invariant: linkedin values canonicalize here, not at the
    // value source — every path (profile, memory replay, manual captures)
    // converges on this one write, ending the intermittent no-www flake
    if (typeof value === 'string' && /linkedin\.com/i.test(value) && !/^https:\/\/www\.linkedin\.com/i.test(value)) {
      value = canonicalLinkedIn(value);
    }
    try {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
    if (descriptor?.set) descriptor.set.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('blur', { bubbles: true }));    } finally { automationWriting = false; }
  }

  // per-character synthetic typing: hardened combobox widgets (greenhouse's
  // remix variant verified live) ignore bulk value-sets entirely — the menu
  // never opens, the filter never runs. keydown → value-increment → InputEvent
  // with proper inputType → keyup, one character at a time, is the minimal
  // sequence their handlers accept as typing.
  async function typeSynthetic(el, text) {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    for (const ch of text) {
      automationWriting = true;
      try {
        el.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true }));
        setter.call(el, el.value + ch);
        el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: ch }));
        el.dispatchEvent(new KeyboardEvent('keyup', { key: ch, bubbles: true }));
      } finally {
        automationWriting = false;
      }
      await new Promise((r) => setTimeout(r, 60 + Math.random() * 50));
    }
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
    const allFieldsPre = deepQueryAll('input, textarea, select');
    const hasDialCodeField = allFieldsPre.some((el) => {
      const hay = [el.getAttribute('name'), el.getAttribute('id'), labelFor(el)].filter(Boolean).join(' ');
      return /country[ _-]?(code|dial)|dial[ _-]?code|phone[ _-]?(country[ _-]?)?code|\bisd\b/i.test(hay);
    }) || deepQueryAll('select').filter(isVisible).some((sel) =>
      // greenhouse-style phone widgets: a select of 'India (+91)' options —
      // name/id regexes never see it, but the option content is unambiguous.
      // verified live: without this the phone doubled the country prefix.
      Array.from(sel.options ?? []).filter((o) => /\+\d{1,3}/.test(o.text ?? '')).length >= 3)
      // custom dial widgets (greenhouse embeds use them): a combobox/button
      // whose visible text IS a dial prefix. thrice-reproduced defect — the
      // native-select leg alone never fired on greenhouse-family widgets.
      || deepQueryAll('[role="combobox"], button').filter(isVisible).some((el) => {
        const t = (el.innerText ?? el.textContent ?? '').trim();
        return /^\+\d{1,3}\s*$/.test(t) || /\(\+\d{1,3}\)/.test(t);
      });
    const jobLocation = (() => { try { return extractJobContext()?.location ?? ''; } catch { return ''; } })();
    const ctx = { hasDialCodeField, jobLocation };
    const inputs = deepQueryAll('input, textarea').filter(isVisible);
    for (const input of inputs) {
      const type = (input.getAttribute('type') ?? 'text').toLowerCase();
      if (['hidden', 'submit', 'button', 'checkbox', 'radio', 'file', 'password', 'image'].includes(type)) continue;
      if (input.value && input.value.trim().length > 0) continue; // never overwrite truth
      if (userTouched.has(input)) continue; // human committed — automation yields
      const key = classifyField({
        name: input.getAttribute('name') ?? '',
        id: input.getAttribute('id') ?? '',
        placeholder: input.getAttribute('placeholder') ?? '',
        label: labelFor(input),
        type,
      });
      if (!key) continue;
      // textareas ask for prose — factoid values (school names, cities, phone
      // numbers) are never the right answer in an essay box. dogfooded live:
      // 'please share your rationale for the high school performance selections'
      // matched /school/ and got the university name sprayed in. the only prose
      // we truthfully hold is the cover letter.
      if (input instanceof HTMLTextAreaElement && key !== 'coverLetter') continue;
      // combobox inputs (react-select et al) are controlled: raw text writes
      // get cleared on blur without committing a selection — guaranteed
      // corruption disguised as a fill. custom-dropdown logic owns these.
      if (input.getAttribute('role') === 'combobox') continue;
      let effCtx = ctx;
      if (key === 'phone' && !ctx.hasDialCodeField) {
        // proximity detection: global widget scans miss variants — but a dial
        // picker always sits in the phone input's own form group. scan up to
        // three ancestors for any visible dial-prefix text or options.
        let node = input.parentElement;
        for (let depth = 0; node && depth < 4; depth += 1, node = node.parentElement) {
          const groupText = (node.innerText ?? '').slice(0, 400);
          const hasDial = /\+\d{1,3}/.test(groupText)
            && (node.querySelector('select, button, [role="combobox"]') != null)
            && Array.from(node.querySelectorAll('select, button, [role="combobox"], option')).some((el) =>
              /\+\d{1,3}/.test((el.innerText ?? el.text ?? '').slice(0, 60)));
          if (hasDial) { effCtx = { ...ctx, hasDialCodeField: true }; break; }
        }
      }
      let value = valueForField(key, profile, effCtx);
      if (!value) continue;
      input.scrollIntoView({ block: 'center', behavior: 'instant' });
      input.focus();
      await new Promise((r) => setTimeout(r, 60 + Math.random() * 120)); // human rhythm
      if (key === 'phone' && input.closest('.iti')) {
        // intl-tel-input owns this field: it holds the dial code in its own
        // country-picker button and parses the text box as NATIONAL format —
        // a pasted +91… never round-trips through user keystrokes, so the
        // widget shows one country while the text carries another country's
        // prefix (the double-prefix bug, five live repros). the widget's own
        // API is the correct integration point: setNumber() switches the
        // picker AND formats the text atomically.
        // chrome isolated worlds: content scripts share the DOM but not the
        // page's JS object graph — input.iti (the widget instance) is a
        // page-world expando, forever invisible here. the bridge is the
        // background worker executing in the MAIN world.
        const full = String(profile.phone ?? '').trim();
        const e164 = full.startsWith('+') ? full : `+${full.replace(/\D/g, '')}`;
        // attributes are part of the shared DOM — visible in both worlds —
        // so a temporary marker is a reliable bridge where expandos are not.
        input.setAttribute('data-orbit-iti-target', '1');
        try {
          const resp = await chrome.runtime.sendMessage({
            type: 'orbit-mainworld-iti-setnumber',
            number: e164,
          });
          if (resp?.ok) {
            input.classList.add('orbit-copilot-filled');
            filled.push(key);
            onProgress?.(key);
            continue;
          }
        } catch { /* fall through to national-format write */ }
        input.removeAttribute('data-orbit-iti-target');
        // widget present but API unreachable — write national format without
        // the country code rather than a misleading international string.
        value = value.replace(/^\+\d{1,3}[\s-]?/, '').trim();
      }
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
      const wanted = valueForField(key, profile, ctx);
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
    const dropdownFilled = await fillCustomDropdowns(profile, ctx, onProgress);
    filled.push(...dropdownFilled);
    // country correction pass: workday preselects its own default ('United
    // States of America') and every guard treats a set value as sacred — but
    // a PORTAL default is not a USER choice, and shipping the wrong country
    // corrupts the whole form (phone code, state, address validation cascade
    // — all verified live). rules: only the country key, only when posting
    // geography is confident, only when the current value contradicts it,
    // only once per control (tagged), never a matching value.
    const inferredCountry = valueForField('country', profile, ctx);
    if (inferredCountry) {
      for (const trigger of findCustomDropdowns()) {
        if (trigger.dataset.orbitCountryCorrected) continue;
        const label = labelOfWidget(trigger);
        const key = classifyField({ name: trigger.getAttribute('name') ?? '', id: trigger.getAttribute('id') ?? '', placeholder: '', label, type: 'select' });
        if (key !== 'country') continue;
        const current = (trigger.innerText ?? '').trim();
        if (!current || /^select|choose/i.test(current)) continue; // unset — the main pass handles it
        if (current.toLowerCase().includes(inferredCountry.toLowerCase())) continue; // already right
        trigger.dataset.orbitCountryCorrected = '1';
        try {
          trigger.scrollIntoView({ block: 'center', behavior: 'instant' });
          trigger.click();
          await new Promise((r) => setTimeout(r, 350 + Math.random() * 200));
          const options = deepQueryAll('[role="option"], [role="listbox"] li, [data-automation-id*="menuItem"], ul[class*="menu"] li, [class*="__option"], [id*="-option-"], [class*="-option"]').filter(isVisible).filter((el) => (el.innerText ?? el.textContent ?? '').trim().length > 0);
          const match = options.find((o) => (o.innerText ?? '').trim().toLowerCase() === inferredCountry.toLowerCase())
            ?? options.find((o) => (o.innerText ?? '').trim().toLowerCase().startsWith(inferredCountry.toLowerCase()));
          if (match) {
            match.click();
            await new Promise((r) => setTimeout(r, 150));
            trigger.classList?.add('orbit-copilot-filled');
            filled.push('dropdown:country-corrected');
            onProgress?.('country');
          } else {
            document.activeElement?.blur?.();
            trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            document.body.click();
          }
        } catch { /* leave the portal default untouched rather than break the form */ }
      }
    }
    return filled;
  }

  // ---- custom dropdowns: workday/greenhouse render country, state, degree and
  // phone-code controls as button-triggered listboxes, not native selects — the
  // text-input engine is mechanically blind to them (dogfooding: country
  // inference existed but could never fire). correctness rules apply harder
  // here: a wrong dropdown selection is invisible until review, so we only
  // click options whose match is unambiguous. ----
  function labelOfWidget(el) {
    // workday wraps the control in a labelled container; aria-label is the
    // cleanest source when present
    const aria = el.getAttribute('aria-label');
    if (aria) return aria;
    const labelledBy = el.getAttribute('aria-labelledby');
    if (labelledBy) {
      const src = document.getElementById(labelledBy.split(' ')[0]);
      if (src) return src.innerText ?? '';
    }
    const container = el.closest('[class*="field"], [data-automation-id*="formField"], li, div');
    const lab = container?.querySelector('label');
    if (lab) return lab.innerText ?? '';
    return el.innerText ?? '';
  }

  function findCustomDropdowns() {
    // combobox inputs ARE the trigger on react-select-class widgets (verified
    // live on greenhouse's remix variant: no button, no haspopup — the input
    // itself opens and filters the menu). excluded from the raw input fill
    // path for the same reason: controlled widgets only commit selections.
    const triggers = deepQueryAll('button[aria-haspopup], [role="button"][aria-haspopup], [data-automation-id*="dropdown"], [data-automation-id*="select"], input[role="combobox"]');
    return triggers.filter((el) => isVisible(el) && !el.disabled && !(el.tagName === 'INPUT' && el.readOnly === false && el.type === 'search'));
  }

  function dropdownIsSet(el) {
    const text = (el.innerText ?? '').trim();
    // unset workday triggers carry placeholder-ish or empty text; aria-expanded
    // state tells nothing about value. conservative: treat empty or
    // 'select'-ish text as unset, anything substantive as already answered.
    if (!text) return false;
    if (/^select|choose|^--/i.test(text)) return false;
    return text.length > 1;
  }

  async function fillCustomDropdowns(profile, ctx, onProgress) {
    const filled = [];
    for (const trigger of findCustomDropdowns()) {
      if (dropdownIsSet(trigger)) continue;
      if (userTouched.has(trigger)) continue; // human committed — automation yields
      const label = labelOfWidget(trigger);
      const key = classifyField({
        name: trigger.getAttribute('name') ?? '',
        id: trigger.getAttribute('id') ?? '',
        placeholder: '',
        label,
        type: 'select',
      });
      if (!key) continue;
      const wanted = valueForField(key, profile, ctx);
      if (!wanted) continue;
      try {
        trigger.scrollIntoView({ block: 'center', behavior: 'instant' });
        trigger.click();
        await new Promise((r) => setTimeout(r, 350 + Math.random() * 250));
        // typeahead filtering first: long virtualized lists (200+ countries on
        // greenhouse) can't be exact-matched by scanning — the target option
        // may not even be rendered. if the listbox carries a filter input,
        // type the wanted value and let the list shrink first.
        let filterInput = deepQueryAll('[role="listbox"] input, [data-automation-id*="menu"] input, input[type="search"], div[role="dialog"] input').filter(isVisible)[0];
        if (!filterInput && trigger.tagName === 'INPUT' && trigger.getAttribute('role') === 'combobox') {
          // react-select anatomy: the combobox input IS the filter — typed
          // text shrinks the list in place (verified live on greenhouse's
          // remix-css variant: separate filter inputs don't exist there).
          filterInput = trigger;
        }
        // city-token query for location fields: profile locations carry
        // neighborhoods and state noise ('Whitefield, Bangalore') while
        // typeahead options are gazetteer-shaped ('Bangalore, Karnataka,
        // India') — the full string neither filters nor matches. the first
        // comma-segment is the city, and cities are how gazetteers index.
        const query = key === 'location' ? wanted.split(',')[0].trim() : wanted;
        if (filterInput) {
          if (filterInput.getAttribute('role') === 'combobox') {
            await typeSynthetic(filterInput, query);
          } else {
            setNativeValue(filterInput, query);
          }
          await new Promise((r) => setTimeout(r, 500 + Math.random() * 200));
        }
        // the listbox may render anywhere in the dom (often a portal at body
        // level) — scan globally, visible options only
        const options = deepQueryAll('[role="option"], [role="listbox"] li, [data-automation-id*="menuItem"], ul[class*="menu"] li, [class*="__option"], [id*="-option-"], [class*="-option"]').filter(isVisible).filter((el) => (el.innerText ?? el.textContent ?? '').trim().length > 0);
        if (options.length === 0) {
          document.activeElement?.blur?.();
          trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          document.body.click();
          continue;
        }
        const wantedLow = wanted.toLowerCase();
        const queryLow = query.toLowerCase();
        // exact-then-prefix matching only: fuzzy substring matching on country
        // lists picks 'United States' for 'India' never, but 'India' vs
        // 'Indonesia' is exactly the failure class correctness-over-coverage
        // exists to prevent. for location fields the match target is the city
        // token — options are gazetteer-shaped and start with the city.
        const matchTarget = key === 'location' ? queryLow : wantedLow;
        const exact = options.find((o) => (o.innerText ?? '').trim().toLowerCase() === matchTarget);
        const prefix = exact ? null : options.find((o) => (o.innerText ?? '').trim().toLowerCase().startsWith(matchTarget));
        const chosen = exact ?? prefix;
        if (!chosen) {
          // decline CLEANLY: a half-open dropdown is worse than an unanswered
          // one — the user can't tell whether the extension touched it at all
          document.activeElement?.blur?.();
          trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
          document.body.click();
          continue;
        }
        chosen.click();
        await new Promise((r) => setTimeout(r, 250));
        // commit verification: react-select clears uncommitted text on blur —
        // a click that missed the option leaves the widget empty while the
        // fill claims success. verify SOMETHING substantive is now displayed
        // (single-value label or input value) before claiming the field.
        const committed = trigger.tagName === 'INPUT'
          ? (trigger.value ?? '').trim().length > 0
          : dropdownIsSet(trigger);
        if (!committed) {
          document.activeElement?.blur?.();
          continue;
        }
        trigger.classList?.add('orbit-copilot-filled');
        filled.push('dropdown:' + key);
        onProgress?.(key);
      } catch { /* leave the control as found */ }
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
    let fileInputs = [...deepQueryAll('input[type="file"]')];
    if (fileInputs.length === 0) return { ok: false, error: 'no upload field on this page' };
    // label-aware targeting: forms increasingly carry BOTH resume and cover-
    // letter file inputs, and dom order is arbitrary — attaching the resume
    // into the cover-letter slot submits the resume twice and no letter
    // (dogfooded live on mongodb: actively harmful). resume-labeled inputs
    // first, unlabeled next, cover-letter-labeled never.
    const fiLabel = (fi) => `${labelFor(fi)} ${fi.getAttribute('name') ?? ''} ${fi.getAttribute('id') ?? ''}`.toLowerCase();
    const isCover = (fi) => /cover/.test(fiLabel(fi));
    const isResume = (fi) => /resume|cv|curriculum/.test(fiLabel(fi));
    fileInputs = [
      ...fileInputs.filter((fi) => isResume(fi)),
      ...fileInputs.filter((fi) => !isResume(fi) && !isCover(fi)),
    ];
    if (fileInputs.length === 0) return { ok: false, error: 'only cover-letter slots on this page — resume not attached' };
    const file = base64ToFile(b64, fileName);
    const dt = new DataTransfer();
    dt.items.add(file);
    for (const fi of fileInputs) {
      try {
        // idempotency guard: same input already populated, or the widget's
        // rendered file list already shows this filename — either way attaching
        // again pollutes the application with duplicates
        if (fi.files && fi.files.length > 0) return { ok: true, fileName: fi.files[0].name, already: true };
        const widget = fi.closest('div')?.parentElement;
        if (widget && (widget.innerText ?? '').includes(fileName)) return { ok: true, fileName, already: true };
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

  // ---- ambient job-page context: the side panel's eyes. Reads whatever the
  // posting exposes — title, company, location, posted age, JD — using
  // per-site containers first (LinkedIn/Naukri/Wellfound/ATS), generic
  // fallbacks after. Runs even when no application form exists, because the
  // analysis/pinning surface matters on listing pages too. ----
  function pickText(selectors, { max = 120 } = {}) {
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      const text = el?.innerText?.trim().replace(/\s+/g, ' ') ?? '';
      if (text.length > 1 && text.length < max) return text;
    }
    return '';
  }

  function extractPostedAge() {
    const direct = pickText([
      '.jobs-unified-top-card__posted-date', '.posted-time-ago__text',
      '[class*="posted-date"]', '[class*="postedAgo"]', '.job-posted-on',
      '[class*="posted-on"]', '.posting-date', 'time',
    ], { max: 90 });
    if (direct && /ago|today|just now|posted/i.test(direct)) return direct;
    // generic scan: the top of the visible text often carries "Posted 2 days ago"
    const head = (document.body.innerText ?? '').slice(0, 1500);
    const withVerb = head.match(/(?:re)?posted[^.\n]{0,40}?(\d+\s*(?:min|minute|hour|hr|day|week|month)s?\s*ago)/i);
    if (withVerb) return (/repost/i.test(withVerb[0]) ? 'Reposted ' : '') + withVerb[1].trim();
    const bare = head.match(/\b(\d+\s*(?:min|minute|hour|hr|day|week|month)s?\s*ago)\b/i);
    if (bare) return bare[1].trim();
    if (/reposted/i.test(head)) return 'Reposted';
    return '';
  }

  function extractJobContext() {
    const host = location.hostname;
    let jobTitle = '';
    let company = '';
    let locationText = '';

    if (/linkedin\.com/.test(host)) {
      jobTitle = pickText([
        '.job-details-jobs-unified-top-card__job-title h1', '.jobs-unified-top-card__job-title',
        'h1.top-card-layout__title', '.jobs-unified-top-card h1',
      ]);
      company = pickText([
        '.job-details-jobs-unified-top-card__company-name', '.jobs-unified-top-card__company-name',
        '.topcard__org-name-link', '.top-card-layout__second-subline a',
      ]);
      locationText = pickText([
        '.job-details-jobs-unified-top-card__primary-description-container .jobs-unified-top-card__bullet',
        '.jobs-unified-top-card__bullet', '.topcard__flavor--bullet',
      ]);
    } else if (/naukri\.com/.test(host)) {
      jobTitle = pickText(['h1.jd-header-title', '.jd-header-title', 'h1']);
      company = pickText(['.jd-header-comp-name', '[class*="companyName"]', '.comp-name']);
      locationText = pickText(['.loc', '[class*="location"] .locWdth', '.loc-container']);
    } else if (/wellfound\.com/.test(host)) {
      jobTitle = pickText(['h1', '[class*="jobTitle"]']);
      company = pickText(['[class*="companyName"]', '[class*="startupName"]']);
      locationText = pickText(['[class*="location"]']);
    } else if (/myworkdayjobs\.com/.test(host)) {
      jobTitle = pickText(['[data-automation-id="jobPostingHeader"]', 'h1']);
      company = pickText(['[data-automation-id="company"]', '.css-1x8vvp0']);
      locationText = pickText(['[data-automation-id="locations"]', '[class*="location"]']);
    } else {
      // Greenhouse / Lever / Ashby / SmartRecruiters / Workable / generic
      jobTitle = pickText([
        '.posting-headline h2', '.posting h1', 'h1.app-title', '.job-post__title',
        '[class*="jobTitle"]', '[class*="job-title"]', 'h1',
      ]);
      locationText = pickText(['.posting-categories .location', '[class*="location"]'], { max: 80 });
    }

    if (!jobTitle) {
      // last resort: document title minus chrome noise
      const t = document.title.replace(/\s*[|–-]\s*(careers|jobs|linkedin|naukri).*$/i, '').trim();
      if (t.length > 4 && t.length < 110) jobTitle = t;
    }
    if (!company) company = extractCompanyHint();

    const death = detectPostingDeath();
    return {
      jobUrl: location.href,
      jobTitle: jobTitle.slice(0, 140),
      company: company.slice(0, 90),
      location: locationText.slice(0, 90),
      postedAge: extractPostedAge(),
      jdText: extractJobDescriptionText(),
      dead: death.dead,
      deadReason: death.reason,
    };
  }

  // ---- dead-posting detection: enterprise reqs close and repost constantly —
  // a user analyzing a 404 page as a '50% low-fit' match is being lied to by
  // omission. the extension sees the RENDERED page, which makes it the only
  // surface that can know for sure. per-ATS death signatures, conservative:
  // only unambiguous death text, never inference from missing content alone.
  function detectPostingDeath() {
    const text = (document.body?.innerText ?? '').slice(0, 4000);
    const host = location.hostname;
    const signatures = [
      { re: /the page you are looking for doesn'?t exist/i, ats: 'workday' },
      { re: /job (posting )?(is )?no longer (available|accepting)/i, ats: 'generic' },
      { re: /this job (has|posting has) been (closed|filled|removed)/i, ats: 'generic' },
      { re: /position (has been )?(filled|closed|eliminated)/i, ats: 'generic' },
      { re: /job not found/i, ats: 'greenhouse' },
      { re: /page not found/i, ats: 'generic-weak' },
      { re: /no longer accepting applications/i, ats: 'generic' },
      { re: /this requisition (is|has been) closed/i, ats: 'generic' },
    ];
    for (const sig of signatures) {
      if (!sig.re.test(text)) continue;
      // 'page not found' is weak on non-ATS pages — require an ATS host or a
      // jobs-ish url for it, or every random 404-looking page false-fires.
      if (sig.ats === 'generic-weak') {
        const atsish = /myworkdayjobs|greenhouse|lever|ashby|smartrecruiters|workable|icims|successfactors/i.test(host)
          || /\/(job|jobs|careers?|posting|requisition)\b/i.test(location.pathname);
        if (!atsish) continue;
      }
      return { dead: true, reason: `page carries a death notice (${sig.ats})` };
    }
    return { dead: false, reason: null };
  }

  // Publish ambient context to the background worker whenever it meaningfully
  // changes (SPA navigation re-renders in place — the URL is part of the key).
  let lastPublishedKey = '';
  function publishJobContext() {
    const ctx = extractJobContext();
    if (!ctx.jobUrl) return;
    const meaningful = ctx.jobTitle.length > 3 || ctx.jdText.length > 200;
    if (!meaningful) return;
    const key = ctx.jobUrl + '|' + ctx.jobTitle + '|' + ctx.postedAge;
    if (key === lastPublishedKey) return;
    lastPublishedKey = key;
    chrome.runtime.sendMessage({ type: 'orbit-session-context', context: ctx }, () => void chrome.runtime.lastError);
  }
  let publishTimer = null;
  function schedulePublish(delay = 1200) {
    clearTimeout(publishTimer);
    publishTimer = setTimeout(publishJobContext, delay);
  }

  // panel-driven messages: read context on demand, open panel, guided fill
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg?.type === 'orbit-embed-form-present' && isTopFrame) {
      window.__orbitEmbedFormAnnounced = true;
      mountButton();
      return;
    }
    if (msg?.type === 'orbit-read-context') {
      sendResponse(extractJobContext());
      return false;
    }
    if (msg?.type === 'orbit-start-guided-fill') {
      // the broadcast reaches every frame — only frames holding a form act,
      // so embedded fills execute exactly once, inside the frame that owns
      // the inputs. explicit re-engagement cancels the page dismissal.
      if (!formPresent()) { sendResponse({ ok: true, skipped: 'no-form-in-frame' }); return true; }
      clearFabDismissal();
      mountButton();
      runGuidedFill().then((r) => {
        chrome.runtime.sendMessage({ type: 'orbit-fill-complete-relay', summary: r?.ok ? 'fill-complete' : ('error: ' + (r?.error ?? 'unknown')) }, () => void chrome.runtime.lastError);
        sendResponse({ ok: true });
      }).catch(() => sendResponse({ ok: false }));
      return true;
    }
    if (msg?.type === 'orbit-fill-complete' && isTopFrame) {
      const fab = document.getElementById('orbit-copilot-fab');
      const label = fab?.querySelector('.orbit-fab-label');
      const status = fab?.querySelector('.orbit-fab-status');
      if (label && window.__orbitFillInFlight) {
        window.__orbitFillInFlight = false;
        const ok = msg.summary === 'fill-complete';
        label.textContent = ok ? 'Done — review & submit' : 'Fill with resume-scan';
        if (status) {
          status.style.display = 'block';
          status.textContent = ok
            ? 'Fill complete — review every field before submitting. You click submit, always.'
            : 'Fill hit an error — ' + String(msg.summary ?? '').slice(0, 120);
        }
        if (ok) {
          fab.classList.add('orbit-fab-done');
          const appliedBtn = fab.querySelector('.orbit-fab-applied');
          if (appliedBtn) appliedBtn.style.display = 'inline-block';
        }
      }
      return;
    }
    return false;
  });

  // ---- step 3 of the guided walkthrough: apply remembered screening answers.
  // For every still-empty field we could NOT classify, fuzzy-match its label
  // against the memory bank — exactly the human's own previously-saved answer,
  // never a generated guess. ----
  async function applyQaMemory() {
    const res = await chrome.runtime.sendMessage({ type: 'orbit-get-memory' });
    const entries = res?.entries ?? [];
    if (!entries.length) return { applied: 0, bankSize: 0 };
    let applied = 0;
    const inputs = deepQueryAll('input, textarea').filter(isVisible);
    for (const input of inputs) {
      const type = (input.getAttribute('type') ?? 'text').toLowerCase();
      if (['hidden', 'submit', 'button', 'checkbox', 'radio', 'file', 'password', 'image'].includes(type)) continue;
      if (input.value && input.value.trim().length > 0) continue;
      const label = labelFor(input).trim().replace(/\s+/g, ' ').replace(/\s*[\*†‡]+\s*$/g, '').toLowerCase();
      if (label.length < 8) continue;
      const labelArch = archetypeFor(label);
      const hit = entries.find((e) => {
        const q = String(e.question ?? '').trim().toLowerCase();
        if (q.length < 8) return false;
        // archetype-first: the same visa question phrased two ways at two
        // companies can never text-match but IS the same question. exact
        // archetype equality required — conservative as always.
        if (labelArch && archetypeFor(q) === labelArch) return true;
        return label.includes(q.slice(0, 60)) || q.includes(label.slice(0, 60));
      });
      if (!hit?.answer) continue;
      const answer = /linkedin\.com/i.test(hit.answer) ? canonicalLinkedIn(hit.answer) : hit.answer;
      setNativeValue(input, answer);
      input.classList.add('orbit-copilot-filled');
      applied += 1;
    }
    // selects answer from memory too — the replay half of the learning loop.
    // exact option-text matching only: a wrong screening answer is far worse
    // than an unanswered one, same correctness-over-coverage contract.
    for (const sel of deepQueryAll('select').filter(isVisible)) {
      if (sel.value && sel.value.trim().length > 0 && !/select|choose/i.test(sel.selectedOptions?.[0]?.innerText ?? '')) continue;
      const label = labelFor(sel).trim().replace(/\s+/g, ' ').replace(/\s*[\*†‡]+\s*$/g, '').toLowerCase();
      if (label.length < 8) continue;
      const selArch = archetypeFor(label);
      const hit = entries.find((e) => {
        const q = String(e.question ?? '').trim().toLowerCase();
        if (q.length < 8) return false;
        if (selArch && archetypeFor(q) === selArch) return true;
        return label.includes(q.slice(0, 60)) || q.includes(label.slice(0, 60));
      });
      if (!hit?.answer) continue;
      const wanted = String(hit.answer).trim().toLowerCase();
      const match = [...sel.options].find((o) => o.text.trim().toLowerCase() === wanted)
        ?? [...sel.options].find((o) => o.text.trim().toLowerCase().startsWith(wanted));
      if (!match) continue;
      sel.value = match.value;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
      sel.classList.add('orbit-copilot-filled');
      applied += 1;
    }
    // radios replay: match the group's question text, click the option whose
    // label matches the remembered answer. conservative: exact/prefix only.
    const radioGroups = new Map();
    for (const radio of deepQueryAll('input[type="radio"]').filter(isVisible)) {
      const groupName = radio.getAttribute('name') ?? 'default';
      if (!radioGroups.has(groupName)) radioGroups.set(groupName, []);
      radioGroups.get(groupName).push(radio);
    }
    for (const [, radios] of radioGroups) {
      if (radios.some((r) => r.checked)) continue; // already answered — never overwrite truth
      const label = questionTextForGroup(radios[0]).replace(/\s*[\*†‡]+\s*$/g, '').toLowerCase();
      if (label.length < 8) continue;
      const arch = archetypeFor(label);
      const hit = entries.find((e) => {
        const q = String(e.question ?? '').trim().toLowerCase().replace(/\s*[\*†‡]+\s*$/g, '');
        if (q.length < 8) return false;
        if (arch && archetypeFor(q) === arch) return true;
        return label.includes(q.slice(0, 60)) || q.includes(label.slice(0, 60));
      });
      if (!hit?.answer) continue;
      const wanted = String(hit.answer).trim().toLowerCase();
      const target = radios.find((r) => {
        const t = (labelFor(r) || r.value || '').trim().toLowerCase();
        return t.length > 0 && (t === wanted || t.startsWith(wanted) || wanted.startsWith(t));
      });
      if (!target) continue;
      automationWriting = true;
      try {
        target.click();
        applied += 1;
      } finally { automationWriting = false; }
    }

    // custom dropdown replay: same question matching, reuse the listbox
    // open+exact-match machinery. user-committed triggers are untouched.
    for (const trigger of findCustomDropdowns()) {
      if (dropdownIsSet(trigger) || userTouched.has(trigger)) continue;
      const label = (labelOfWidget(trigger).trim().replace(/\s+/g, ' ') || questionTextForGroup(trigger))
        .replace(/\s*[\*†‡]+\s*$/g, '').toLowerCase();
      if (label.length < 8) continue;
      const arch = archetypeFor(label);
      const hit = entries.find((e) => {
        const q = String(e.question ?? '').trim().toLowerCase().replace(/\s*[\*†‡]+\s*$/g, '');
        if (q.length < 8) return false;
        if (arch && archetypeFor(q) === arch) return true;
        return label.includes(q.slice(0, 60)) || q.includes(label.slice(0, 60));
      });
      if (!hit?.answer) continue;
      const wanted = String(hit.answer).trim().toLowerCase();
      automationWriting = true;
      try {
        trigger.click();
        await new Promise((r) => setTimeout(r, 350 + Math.random() * 200));
        const options = deepQueryAll('[role="option"], [role="listbox"] li, [data-automation-id*="menuItem"], [class*="__option"], [id*="-option-"]').filter(isVisible);
        const match = options.find((o) => (o.innerText ?? '').trim().toLowerCase() === wanted)
          ?? options.find((o) => (o.innerText ?? '').trim().toLowerCase().startsWith(wanted));
        if (match) {
          match.click();
          applied += 1;
        } else {
          trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        }
      } finally { automationWriting = false; }
    }

    return { applied, bankSize: entries.length };
  }


  // canonical question archetypes — the difference between demo memory and
  // real memory. screening questions are phrased differently at every company
  // ('require sponsorship for employment visa status' vs 'require company
  // sponsorship to maintain work authorization') but they are the same ~10
  // universal questions. capture normalizes to the archetype; replay matches
  // archetype-first, exact-text as fallback. conservative as always: no
  // archetype, no generalization.
  const QUESTION_ARCHETYPES = [
    ['visa-sponsorship', /sponsor|visa status|h-?1b|immigration sponsorship|employment visa/i],
    ['work-authorization', /authori[sz]ed to work|legally eligible|right to work|work authori[sz]ation|eligible to (work|accept employment)/i],
    ['relocation', /relocation|relocate|willing to move|able to move/i],
    ['remote-onsite', /remote|hybrid|on-?site|work from (home|office)|in-?office/i],
    ['years-experience', /years? of (relevant )?(work )?experience|how many years/i],
    ['notice-period', /notice period|when can you (start|join)|earliest start|availability to start/i],
    ['salary-expectation', /salary expectation|expected (ctc|salary|compensation)|compensation expectation|desired (salary|pay)/i],
    ['referral-source', /how did you (hear|learn|find)|source of referral|where did you (hear|find)/i],
    ['age-18', /18 years? (of age|old)|at least 18|legal age/i],
    ['non-compete', /non-?compete|restrictive covenant|conflict of interest|prior employer.*restrict/i],
    ['background-check', /background check|criminal (history|record)|consent to.*screening/i],
    ['travel-willingness', /willing(ness)? to travel|% ?travel|travel requirement/i],
  ];
  function archetypeFor(label) {
    const l = String(label ?? '');
    for (const [key, re] of QUESTION_ARCHETYPES) {
      if (re.test(l)) return key;
    }
    return null;
  }

  function reportStep(step, status, detail) {
    chrome.runtime.sendMessage({ type: 'orbit-fill-step', step, status, detail }, () => void chrome.runtime.lastError);
  }

  // ---- the guided fill: one shared pipeline behind both the floating button
  // and the side panel's "Walk Through Form Fill". Reports every milestone so
  // the docked panel renders the transparent 4-step checklist live. ----
  // ---- SPA step detection: workday-style multi-step applications re-render
  // in place — page 2 arrives with the pill still showing page-1 state and
  // every field empty (dogfooding: users must manually re-fire, and nothing
  // tells them to). after each fill, watch for a wave of NEW empty fillable
  // fields and update the pill copy honestly. no auto-firing — the user
  // always pulls the trigger. ----
  let stepWatcher = null;
  function countEmptyFillableFields() {
    const inputs = deepQueryAll('input, textarea').filter(isVisible);
    let n = 0;
    for (const input of inputs) {
      const type = (input.getAttribute('type') ?? 'text').toLowerCase();
      if (['hidden', 'submit', 'button', 'checkbox', 'radio', 'file', 'password', 'image'].includes(type)) continue;
      if (input.value && input.value.trim().length > 0) continue;
      const key = classifyField({
        name: input.getAttribute('name') ?? '',
        id: input.getAttribute('id') ?? '',
        placeholder: input.getAttribute('placeholder') ?? '',
        label: labelFor(input),
        type,
      });
      if (key) n += 1;
    }
    return n;
  }

  function watchForNextStep() {
    if (stepWatcher) stepWatcher.disconnect();
    let debounce = null;
    stepWatcher = new MutationObserver(() => {
      clearTimeout(debounce);
      debounce = setTimeout(() => {
        const empty = countEmptyFillableFields();
        const label = document.querySelector('.orbit-fab-label');
        // 3+ newly-empty fillable fields means a fresh step rendered — fewer
        // is incidental dom noise. never overwrite mid-fill state.
        if (empty >= 3 && label && !window.__orbitFillRunning && !/next step/i.test(label.textContent ?? '')) {
          label.textContent = 'Next step detected — click to fill';
        }
      }, 1200);
    });
    stepWatcher.observe(document.body, { childList: true, subtree: true });
    // stop watching after 20 minutes — application sessions end, observers shouldn't
    setTimeout(() => stepWatcher?.disconnect(), 20 * 60 * 1000);
  }

  async function runGuidedFill() {
    const auth = await chrome.runtime.sendMessage({ type: 'orbit-status' });
    if (!auth?.paired) {
      reportStep(1, 'active', auth?.online === false ? 'resume-scan dashboard offline — launch it first' : 'Not paired — pair the extension first');
      // recovery watch: pairing self-heals constantly (fleet rolls, transient
      // 502s, service-worker restarts) — a stale error that never clears
      // tells the user it's broken exactly when it started working (#463).
      // poll quietly; when pairing returns, say so in place.
      let polls = 0;
      const recoveryTimer = setInterval(async () => {
        polls += 1;
        if (polls > 40) { clearInterval(recoveryTimer); return; } // 10 minutes, then give up quietly
        try {
          const now = await chrome.runtime.sendMessage({ type: 'orbit-status' });
          if (now?.paired) {
            clearInterval(recoveryTimer);
            reportStep(1, 'active', 'Connection restored — click Fill again to continue');
          }
        } catch { /* service worker mid-restart — try again next tick */ }
      }, 15000);
      return { ok: false, error: 'not-paired' };
    }

    reportStep(1, 'active', 'Tailoring against this exact job description…');
    chrome.runtime.sendMessage({ type: 'orbit-fill-report', url: location.href, fieldsFilled: [], phase: 'started' });
    const jdText = extractJobDescriptionText();
    const company = extractCompanyHint();
    const prepared = await chrome.runtime.sendMessage({
      type: 'orbit-prepare',
      jobUrl: location.href,
      jobTitle: document.title.slice(0, 120),
      company,
      jdText,
    });

    let profile;
    let coverNote = '';
    let tailored = false;
    let preparedJobId = null;
    if (prepared?.ok && prepared.profile) {
      profile = prepared.profile;
      profile.__coverNote = prepared.coverNote ?? '';
      coverNote = prepared.coverNote ?? '';
      tailored = Boolean(prepared.tailored);
      preparedJobId = prepared.jobId ?? null;
    } else {
      const profileRes = await chrome.runtime.sendMessage({ type: 'orbit-get-profile' });
      if (!profileRes?.ok) {
        reportStep(1, 'active', prepared?.error ?? profileRes?.error ?? 'Could not load profile');
        return { ok: false, error: 'profile-unavailable' };
      }
      profile = profileRes.profile;
    }
    window.__orbitProfileCache = profile;
    window.__orbitLastCoverNote = coverNote;
    window.__orbitLastCompany = company;
    window.__orbitPreparedJobId = preparedJobId;

    // step 1 — profile fields
    reportStep(1, 'active', 'Populating profile fields…');
    const filled = await fillForm(profile);
    reportStep(1, 'done', filled.length ? filled.length + ' profile fields populated' : 'No empty profile fields matched');
    // honesty pass: a cover-letter field left empty is a user action item,
    // not silence. the generic summary is never a truthful answer to 'why
    // do you want to work here' — so we skip rather than spray it in, and
    // say so.
    const coverFieldPresent = deepQueryAll('textarea, input[type="text"]').filter(isVisible).some((el) => {
      const key = classifyField({
        name: el.getAttribute('name') ?? '',
        id: el.getAttribute('id') ?? '',
        placeholder: el.getAttribute('placeholder') ?? '',
        label: labelFor(el),
        type: el.tagName === 'TEXTAREA' ? 'textarea' : 'text',
      });
      return key === 'coverLetter' && !(el.value ?? '').trim();
    });
    if (coverFieldPresent && !coverNote) {
      reportStep(1, 'done', filled.length + ' fields populated — cover letter left empty: tailor this posting first, or write it yourself (a generic summary is never the right answer there)');
    }
    watchForNextStep();
    window.__orbitFieldsFilled = filled;

    // step 2 — tailored PDF attach
    reportStep(2, 'active', 'Attaching tailored PDF via DataTransfer…');
    const resume = await attachResume(prepared?.ok ? prepared : null);
    reportStep(2, resume.ok ? 'done' : 'active',
      resume.ok
        ? (tailored ? 'Tailored PDF attached — evidence-bound to this job' : 'Resume PDF attached')
        : 'Attach manually: ' + (resume.error ?? 'unavailable'));

    // step 3 — screening memory
    reportStep(3, 'active', 'Applying remembered screening answers…');
    const mem = await applyQaMemory();
    reportStep(3, 'done',
      mem.applied
        ? mem.applied + ' saved answers applied — novel fields offer “+ Save Answer”'
        : mem.bankSize ? 'No unanswered fields matched the memory bank' : 'Memory bank empty — novel fields offer “+ Save Answer”');
    watchForMemoryCapture();

    // step 4 — the amber human gate: never auto-submit
    reportStep(4, 'gate', 'Review everything, then click submit yourself — the extension never does');

    chrome.runtime.sendMessage({
      type: 'orbit-fill-report',
      url: location.href,
      fieldsFilled: filled,
      jobId: preparedJobId,
    });
    return { ok: true, filled, resume, tailored, coverNote, preparedJobId, company };
  }

  // ---- floating copilot button ----
  function formPresent() {
    if (deepQueryAll('input[type="email"], input[name*="email" i], input[id*="email" i]').some(isVisible)
      || deepQueryAll('input[type="file"]').length > 0) return true;
    // account-walled tenants (workday wd1/wd5 behind login) capture email at
    // account creation — page 1 carries name/country/phone with neither an
    // email input nor a file input, and the pill never mounted exactly where
    // the country correction lives (mastercard wd1 dogfood). any visible
    // classifiable text input on a jobs-ish page is form enough.
    if (!/myworkdayjobs|greenhouse|lever|ashby|smartrecruiters|workable|icims|successfactors|oraclecloud/i.test(location.hostname)
      && !/(job|apply|career|requisition)/i.test(location.pathname)) return false;
    return deepQueryAll('input[type="text"], input[type="tel"], input:not([type])').filter(isVisible).length >= 2;
  }

  // ---- save-to-memory: when the user manually answers a novel screening
  // field we could not classify, offer an inline chip to remember it. ----
  function offerMemoryChip(anchorEl, label, value) {
    document.getElementById('orbit-memory-chip')?.remove();
    const chip = document.createElement('button');
    chip.id = 'orbit-memory-chip';
    chip.type = 'button';
    chip.className = 'orbit-memory-chip';
    chip.textContent = '+ Save to resume-scan Memory';
    const rect = anchorEl.getBoundingClientRect();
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
  }

  // selects learn too: screening questions on workday/greenhouse are mostly
  // dropdowns — answering the identical mastercard yes/no questions manually
  // across applications (dogfooded, twice) proved the memory bank was blind
  // to exactly the repetitive fields it exists for. change events fire once
  // per deliberate choice, so no debounce needed.
  function captureSelectValue(sel) {
    const opt = sel.selectedOptions?.[0];
    const value = (opt?.innerText ?? '').trim();
    if (!value || /^select|choose|^--/i.test(value)) return;
    const key = classifyField({
      name: sel.getAttribute('name') ?? '',
      id: sel.getAttribute('id') ?? '',
      placeholder: '',
      label: labelFor(sel),
      type: 'select',
    });
    if (engineCanFill(key)) return; // engine-filled fields don't need memory
    const label = labelFor(sel).trim().replace(/\s+/g, ' ').slice(0, 200);
    if (label.length < 4) return;
    captureMemorySilently(sel, label, value);
  }

  function watchSelectMemoryCapture() {
    for (const sel of deepQueryAll('select').filter(isVisible)) {
      if (sel.__orbitMemoryWatched) continue;
      sel.__orbitMemoryWatched = true;
      sel.addEventListener('change', () => captureSelectValue(sel));
    }
    // value-diff leg: greenhouse overlay widgets update the backing select
    // programmatically with NO change event — listeners alone never fire and
    // capture stayed dead through five dogfooded applications. diff values
    // on each pass; a transition from empty to committed (not written by
    // automation, not a replay we just performed) is deliberate user truth.
    for (const sel of deepQueryAll('select')) {
      const cur = sel.value ?? '';
      const prev = sel.__orbitLastValue ?? '';
      if (!prev && cur && !automationWriting && !sel.classList.contains('orbit-copilot-filled')) {
        if (isVisible(sel) || sel.closest('[class*="select"], [class*="dropdown"]')) {
          captureSelectValue(sel);
        }
      }
      sel.__orbitLastValue = cur;
    }
  }


  // question text for grouped controls: fieldset/legend is the rare case —
  // most form libraries render the question as a sibling div/label above the
  // options. climb up to five ancestors, first question-ish text block wins.
  function questionTextForGroup(el) {
    let node = el.parentElement;
    for (let depth = 0; node && depth < 6; depth += 1, node = node.parentElement) {
      const candidates = node.querySelectorAll('legend, label, [class*="label"], [class*="question"], [class*="Question"], h2, h3, h4, p');
      for (const cand of candidates) {
        if (cand.contains(el)) continue; // the answer's own label, not the question
        const t = (cand.innerText ?? '').trim().replace(/\s+/g, ' ');
        if (t.length >= 8 && t.length <= 220) return t.slice(0, 200);
      }
    }
    return '';
  }

  // custom dropdown capture: the dominant screening-control family on
  // greenhouse/ashby/workday is not a native select at all — capture was
  // blind to exactly the controls it needed to learn. react-select renders
  // its menu INSIDE the trigger's container — resolve ownership by climbing
  // from the clicked option to the nearest ancestor that also contains a
  // combobox. dom-order fallback mislabels questions as engine-covered
  // fields and capture aborts silently (dogfooded: the country widget first
  // in dom order swallowed every compliance answer on the page).
  document.addEventListener('click', (ev) => {
    if (!ev.isTrusted) return;
    if (!(ev.target instanceof HTMLElement)) return;
    const opt = ev.target.closest('[role="option"], [role="listbox"] li, [data-automation-id*="menuItem"], [class*="__option"], [id*="-option-"], [class*="-option"]');
    if (!opt) return;
    const value = (opt.innerText ?? '').trim();
    if (!value || value.length > 120 || /^select|choose/i.test(value)) return;
    // ownership by proximity: climb until an ancestor contains a combobox —
    // inline menus share the outer wrapper with their control
    let owner = null;
    let node = opt.parentElement;
    for (let depth = 0; node && depth < 8 && !owner; depth += 1, node = node.parentElement) {
      owner = node.querySelector('[role="combobox"], button[aria-haspopup], [aria-haspopup="listbox"]');
    }
    // portaled menus detach from the trigger — fall back to the open one
    if (!owner) {
      owner = deepQueryAll('[role="combobox"], button[aria-haspopup], [aria-haspopup="listbox"]')
        .filter((el) => el.getAttribute('aria-expanded') === 'true')[0];
    }
    if (!owner) return;
    const ariaLabelIds = (owner.getAttribute('aria-labelledby') ?? '').trim();
    const ariaLabel = ariaLabelIds
      ? ariaLabelIds.split(/\s+/).map((id) => document.getElementById(id)?.innerText?.trim() ?? '').filter((t) => !/^select|choose/i.test(t)).join(' ').trim()
      : '';
    const label = (ariaLabel || questionTextForGroup(owner) || labelOfWidget(owner).trim()).replace(/\s+/g, ' ');
    if (label.length < 8) return;
    const key = classifyField({ name: '', id: '', placeholder: '', label, type: 'select' });
    if (engineCanFill(key)) return; // memory is for what the engine cannot fill
    userTouched.add(owner);
    captureMemorySilently(owner, label.slice(0, 200), value);
  }, true);

  // the learning loop must actually learn: chip-gated capture saved nothing
  // because chips went unclicked (or never rendered on late-spa questions) —
  // the bank stayed empty across five dogfooded applications and replay had
  // nothing to replay. committed answers (change/blur with a real value) are
  // deliberate user truth; capture them silently and confirm with a quiet
  // transient badge. memory lives in local chrome storage — the user owns it,
  // and the panel review surface is the followup.

  // engine-covered means the engine can actually WRITE this field — the
  // profile must yield a value for the classified key. mere label recognition
  // creates a dead zone: the engine can't fill it (no data) yet memory can't
  // learn it (classifier-eaten) — the highest-frequency compliance questions
  // fell exactly there (dogfooded across 12 applications).
  function engineCanFill(key) {
    if (!key) return false;
    try {
      const v = valueForField(key, window.__orbitProfileCache ?? {}, {});
      return typeof v === 'string' && v.trim().length > 0;
    } catch { return false; }
  }

  async function captureMemorySilently(anchorEl, label, value) {
    // decoration variance defeats exact-match replay across sites — strip
    // required-field asterisks and trailing punctuation at storage time
    const cleanLabel = String(label).replace(/\s*[\*†‡]+\s*$/g, '').replace(/\s+/g, ' ').trim();
    const res = await chrome.runtime.sendMessage({ type: 'orbit-save-memory', question: cleanLabel, answer: value });
    if (!res?.ok) return;
    document.getElementById('orbit-memory-chip')?.remove();
    const badge = document.createElement('div');
    badge.id = 'orbit-memory-chip';
    badge.className = 'orbit-memory-chip';
    badge.textContent = '✓ remembered — resume-scan memory';
    const rect = anchorEl.getBoundingClientRect();
    badge.style.position = 'absolute';
    badge.style.top = (window.scrollY + rect.bottom + 4) + 'px';
    badge.style.left = (window.scrollX + rect.left) + 'px';
    badge.style.zIndex = '2147483647';
    badge.style.pointerEvents = 'none';
    document.body.appendChild(badge);
    setTimeout(() => badge.remove(), 2200);
  }

  function watchForMemoryCapture() {
    watchSelectMemoryCapture();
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
        if (engineCanFill(key)) return; // memory supplements what the profile lacks
        const label = labelFor(input).trim().replace(/\s+/g, ' ').slice(0, 200);
        if (label.length < 4) return;
        captureMemorySilently(input, label, value);
      });
    }
    // radios carry the dominant yes/no screening shape and memory was blind
    // to them in both directions. capture the group's committed choice —
    // replay for radios is the followup, but a bank that never records can
    // never grow into one.
    for (const radio of deepQueryAll('input[type="radio"]').filter(isVisible)) {
      if (radio.__orbitMemoryWatched) continue;
      radio.__orbitMemoryWatched = true;
      radio.addEventListener('change', () => {
        if (!radio.checked) return;
        const value = (labelFor(radio) || radio.value || '').trim();
        if (!value) return;
        const label = questionTextForGroup(radio);
        if (label.length < 8) return; // machine names and fragments are noise
        captureMemorySilently(radio, label, value.slice(0, 120));
      });
    }
  }

  // dismissal persists per-PAGE for the life of this tab — a user who dismissed
  // the button must never see it re-mount over the SPA's constant DOM mutations
  // on this posting, but later applications on other pages of the same site keep
  // the fill + Mark Applied affordances, and explicitly starting a guided fill
  // from the side panel re-engages the button
  function fabDismissKey() {
    return 'orbit-fab-dismissed:' + location.host + location.pathname;
  }
  function fabDismissed() {
    try { return sessionStorage.getItem(fabDismissKey()) === '1'; } catch { return false; }
  }
  function clearFabDismissal() {
    try { sessionStorage.removeItem(fabDismissKey()); } catch { /* storage unavailable */ }
  }


  // pill auto-dodge: open menus render behind the pill constantly — covered
  // sponsorship options, consent rows, once the submit button itself. while
  // any listbox/menu is open the pill goes translucent and click-through;
  // interaction returns when the menu closes. cheap collision physics.
  let dodgeTimer = null;
  function updatePillDodge() {
    const fab = document.getElementById('orbit-copilot-fab');
    if (!fab) return;
    const menuOpen = deepQueryAll('[role="listbox"], [role="menu"], [data-automation-id*="menu"]').some((el) => isVisible(el) && (el.innerText ?? '').trim().length > 0);
    fab.style.opacity = menuOpen ? '0.25' : '';
    fab.style.pointerEvents = menuOpen ? 'none' : '';
  }
  document.addEventListener('click', () => {
    clearTimeout(dodgeTimer);
    dodgeTimer = setTimeout(updatePillDodge, 250);
  }, true);


  // ---- cross-frame form announcement: embedded application forms live in
  // cross-origin iframes the top document can't inspect. a frame that finds
  // a form announces it through the background; the TOP frame mounts the
  // pill. fills still execute inside the frame that holds the form — the
  // broadcast start reaches every frame and no-ops where no form exists. ----
  const isTopFrame = window === window.top;
  let announced = false;
  function announceFormIfPresent() {
    if (announced || isTopFrame) return;
    try {
      if (formPresent()) {
        announced = true;
        chrome.runtime.sendMessage({ type: 'orbit-frame-form-present', url: location.href }, () => void chrome.runtime.lastError);
      }
    } catch { /* best-effort */ }
  }

  function mountButton() {
    if (!isTopFrame) return; // the top frame owns the pill; frames only fill
    if (document.getElementById('orbit-copilot-fab') || fabDismissed()) return;
    if (!formPresent() && !window.__orbitEmbedFormAnnounced) return;
    const fab = document.createElement('div');
    fab.id = 'orbit-copilot-fab';
    fab.innerHTML = `
      <div class="orbit-fab-main" title="Drag to move · click to fill">
        <span class="orbit-fab-ring"><span class="orbit-fab-logo">rs</span></span>
        <span class="orbit-fab-label">Fill with resume-scan</span>
      </div>
      <button class="orbit-fab-applied" type="button" style="display:none">✓ Mark Applied</button>
      <button class="orbit-fab-panel" type="button" title="Open the resume-scan side panel">▤ Panel</button>
      <button class="orbit-fab-close" type="button" title="Dismiss">×</button>
      <div class="orbit-fab-status" style="display:none"></div>`;
    document.body.appendChild(fab);

    // fill-progress ring (#513): counts visible fillable controls against the
    // ones the copilot has already marked filled. DOM-derived, so it is honest
    // even when the fill executed inside a cross-origin frame this frame
    // cannot inspect — cross-frame fills simply don't count, never overcount.
    const updateFabProgress = () => {
      try {
        const controls = Array.from(document.querySelectorAll('input, select, textarea'))
          .filter((el) => {
            if (el.type === 'hidden' || el.type === 'submit' || el.type === 'button' || el.type === 'file') return false;
            if (el.disabled || el.readOnly) return false;
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          });
        if (controls.length === 0) return;
        const filled = controls.filter((el) => el.classList.contains('orbit-copilot-filled') || (el.value && String(el.value).trim() !== '')).length;
        const pct = Math.round((filled / controls.length) * 100);
        fab.style.setProperty('--fill-pct', String(pct));
      } catch { /* progress is a nicety — never break the pill over it */ }
    };
    updateFabProgress();
    const progressTimer = setInterval(() => {
      if (!document.getElementById('orbit-copilot-fab')) { clearInterval(progressTimer); return; }
      updateFabProgress();
    }, 2000);

    fab.querySelector('.orbit-fab-close').addEventListener('click', (ev) => {
      ev.stopPropagation();
      try { sessionStorage.setItem(fabDismissKey(), '1'); } catch { /* storage unavailable — removal still applies for this mount */ }
      fab.remove();
    });

    fab.querySelector('.orbit-fab-panel').addEventListener('click', (ev) => {
      ev.stopPropagation();
      chrome.runtime.sendMessage({ type: 'orbit-open-panel' }, () => void chrome.runtime.lastError);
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
      label.textContent = 'Working…';
      window.__orbitFillInFlight = true;
      chrome.runtime.sendMessage({ type: 'orbit-broadcast-fill' }, () => void chrome.runtime.lastError);
      const result = { ok: true, broadcast: true, filled: [], resume: { ok: false } };
      if (!result?.ok) {
        label.textContent = result?.error === 'not-paired' ? 'Not paired / offline' : 'Fill with resume-scan';
        status.textContent = result?.error === 'not-paired'
          ? 'Pair via the side panel and make sure the dashboard is running.'
          : (result?.error ?? 'Could not complete the fill');
        return;
      }
      label.textContent = 'Filling…';
      status.textContent = 'Fill running — progress streams in the side panel. You click submit, always.';
      // the completion relay (orbit-fill-complete) lands the final state —
      // the fill executes inside whichever frame holds the form, possibly a
      // cross-origin embed this frame cannot inspect directly
      setTimeout(() => {
        if (window.__orbitFillInFlight) {
          window.__orbitFillInFlight = false;
          label.textContent = 'Fill with resume-scan';
        }
      }, 90000); // stale-lock cleanup if the relay never arrives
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
        reportStep(4, 'done', 'You confirmed the submission — application recorded');
      } else {
        btn.textContent = res?.error ?? 'Record failed';
      }
    });
  }

  // cheap plausibility pre-gate: with <all_urls> coverage the script boots on
  // every page the user ever opens — running deep shadow-dom scans on every
  // mutation of gmail/youtube would tax exactly the wrong thing. the expensive
  // path only fires when the page plausibly carries an application: job-ish
  // url, or a file input anywhere (application forms need resume upload —
  // virtually nothing else on the web has one). embed coverage is preserved
  // because career pages always satisfy the url leg.
  const PLAUSIBLE_PATH = /job|career|apply|position|requisition|opening|vacanc|hiring|join/i;
  function plausiblyAnApplicationPage() {
    // listing pages are noise: a search-results grid full of job links is not
    // a posting — the panel analyzed mastercard's results page as a 33%
    // 'low-fit job' live. heuristic: many same-ats job-path anchors and no
    // application form means index, not detail. a real posting page may carry
    // a few related-job links, so the bar is deliberately high.
    if (document.querySelector('input[type="file"]')) return true;
    const jobAnchors = deepQueryAll('a[href*="/job"], a[href*="/jobs/"], a[href*="requisition"], a[href*="position"]').filter((a) => {
      const href = a.getAttribute('href') ?? '';
      return /\d{3,}|R-\d|req\d/i.test(href); // posting-detail links carry ids
    });
    const hasApplyForm = deepQueryAll('input, textarea, select').filter(isVisible).length >= 3;
    if (jobAnchors.length >= 6 && !hasApplyForm) return false;
    if (PLAUSIBLE_PATH.test(location.pathname) || PLAUSIBLE_PATH.test(location.hostname)) return true;
    return false;
  }

  // watch for SPA-rendered forms appearing after initial load; also re-scan
  // ambient job context (SPA navigation swaps postings without a page load)
  let mutationTick = 0;
  const observer = new MutationObserver(() => {
    if (!plausiblyAnApplicationPage()) return;
    mountButton();
    mutationTick += 1;
    if (mutationTick % 4 === 0) schedulePublish(900); // debounced — mutation storms are constant on LinkedIn
    if (mutationTick % 6 === 0) {
      try { watchForMemoryCapture(); } catch { /* capture is best-effort */ }
    }
    if (mutationTick % 3 === 0) updatePillDodge();
    if (!announced && mutationTick % 4 === 1) announceFormIfPresent();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });
  if (plausiblyAnApplicationPage()) {
    mountButton();
    schedulePublish(1500); // initial ambient scan once the posting settles
    setTimeout(announceFormIfPresent, 2500); // lazy-rendered embeds settle late
    setTimeout(announceFormIfPresent, 8000);
  }
})();


