// Intelligent semantic form field identification & auto-fill.
// 3-layer hybrid: HF ONNX embeddings (Layer 1) + DOM/a11y heuristics (Layer 2),
// combined with structural priors (Layer 3).

import { logLowConfidenceMapping } from '../automation/telemetry.mjs';

const CANONICAL_SLOTS = [
  { slot: 'fullName', desc: 'full legal name of the candidate person', priors: ['name', 'full name', 'legal name', 'your name', 'candidate name', 'person', 'call you', 'what should we call', 'candidate full name'], types: ['text'] },
  { slot: 'firstName', desc: 'first given name', priors: ['first name', 'given name', 'fname'], types: ['text'] },
  { slot: 'lastName', desc: 'last family surname', priors: ['last name', 'surname', 'family name', 'lname'], types: ['text'] },
  { slot: 'email', desc: 'email address inbox contact', priors: ['email', 'e-mail', 'mail', 'inbox', 'email address'], types: ['email'] },
  { slot: 'phone', desc: 'phone number telephone mobile contact', priors: ['phone', 'telephone', 'mobile', 'tel', 'cell', 'contact number'], types: ['tel'] },
  { slot: 'location', desc: 'current city metro area location where you live', priors: ['location', 'city', 'metro', 'where do you live', 'current city', 'area', 'residence', 'based'], types: ['text'] },
  { slot: 'linkedInUrl', desc: 'linkedin profile url professional footprint online presence link', priors: ['linkedin', 'professional footprint', 'online presence', 'profile url', 'professional profile', 'footprint'], types: ['url', 'text'] },
  { slot: 'portfolioUrl', desc: 'portfolio website personal site url github', priors: ['portfolio', 'website', 'personal site', 'github', 'url', 'site', 'uri'], types: ['url', 'text'] },
  { slot: 'headline', desc: 'professional headline current job title role', priors: ['headline', 'current title', 'job title', 'current role', 'position title'], types: ['text'] },
  { slot: 'yearsExperience', desc: 'total years of professional work experience', priors: ['years', 'experience', 'years of experience', 'total years', 'yoe', 'how many years', 'shipped production', 'enterprise engineering experience'], types: ['number', 'text', 'select'] },
  { slot: 'desiredSalary', desc: 'desired target expected annual compensation salary expectation ctc', priors: ['salary', 'compensation', 'comp', 'pay', 'expectation', 'target annual', 'annual salary', 'compensation range', 'targeting', 'expected ctc', 'expected salary', 'expected compensation', 'desired salary'], types: ['number', 'text'] },
  { slot: 'currentSalary', desc: 'current present annual compensation salary ctc earnings today', priors: ['current ctc', 'current salary', 'present ctc', 'current compensation', 'present salary', 'current annual', 'existing ctc', 'current pay'], types: ['number', 'text'] },
  { slot: 'noticePeriod', desc: 'notice period how soon can you join earliest start joining availability', priors: ['notice period', 'notice days', 'notice in days', 'how soon can you join', 'earliest joining', 'when can you start', 'availability to start', 'joining time', 'able to join', 'joining date', 'start date availability'], types: ['select', 'text', 'number', 'radio'] },
  { slot: 'workMode', desc: 'preferred work arrangement remote hybrid onsite', priors: ['remote', 'hybrid', 'onsite', 'on-site', 'work arrangement', 'work mode', 'work preference', 'arrangement'], types: ['select', 'text', 'radio'] },
  { slot: 'workAuthorization', desc: 'are you legally authorized to work in this country yes or no', priors: ['authorized', 'authorization', 'work auth', 'legally authorized', 'eligible to work', 'right to work'], types: ['select', 'text', 'radio'] },
  { slot: 'sponsorship', desc: 'will you now or in the future require visa sponsorship', priors: ['sponsorship', 'sponsor', 'visa', 'h1b', 'immigration'], types: ['select', 'text', 'radio'] },
  { slot: 'education', desc: 'education background degree university school', priors: ['education', 'degree', 'university', 'school', 'college', 'academic'], types: ['text', 'textarea'] },
  { slot: 'skills', desc: 'core skills technologies tech stack expertise', priors: ['skills', 'technologies', 'tech stack', 'core skills', 'expertise', 'competencies', 'stack'], types: ['text', 'textarea'] },
  { slot: 'coverNote', desc: 'cover letter note message to the hiring team', priors: ['cover letter', 'cover note', 'message', 'additional information', 'anything else', 'blurb', 'pitch'], types: ['textarea'] },
  { slot: 'whyCompany', desc: 'why do you want to work at this company motivation story', priors: ['why', 'motivation', 'why do you want', 'why you want', 'why us', 'why this company', 'story', 'interest', 'why servicenow', 'join'], types: ['textarea'] },
  { slot: 'emailOtp', desc: '6-digit email verification code one time passcode otp 2fa security code', priors: ['otp', 'verification code', '6-digit', 'passcode', 'verify code', '2fa', 'email code', 'otp_entry'], types: ['text', 'number'] },
];

// ---- module state ----
let hfPipeline = null;
let hfStatus = 'cold'; // cold | loading | ready | unavailable
let hfError = null;
let slotEmbeddings = null;
let warmupStartedAt = null;

function meanPoolAndNormalize(tensorData, dims) {
  // feature-extraction pipeline returns [1, seq, hidden]; mean-pool over seq then L2 normalize
  const [seq, hidden] = dims;
  const out = new Float32Array(hidden);
  for (let s = 0; s < seq; s++) {
    for (let h = 0; h < hidden; h++) {
      out[h] += tensorData[s * hidden + h];
    }
  }
  let norm = 0;
  for (let h = 0; h < hidden; h++) {
    out[h] /= seq;
    norm += out[h] * out[h];
  }
  norm = Math.sqrt(norm) || 1;
  for (let h = 0; h < hidden; h++) out[h] /= norm;
  return out;
}

function cosine(a, b) {
  let dot = 0;
  for (let i = 0; i < a.length; i++) dot += a[i] * b[i];
  return dot;
}

export function getFormAiStatus() {
  return {
    hfModel: 'Xenova/all-MiniLM-L6-v2',
    hfStatus,
    hfError,
    warmupStartedAt,
    embeddingSlots: slotEmbeddings ? CANONICAL_SLOTS.length : 0,
    onnxRuntime: 'onnxruntime-node / DirectML / WebGPU',
  };
}

export async function warmupHfModel() {
  if (hfStatus === 'ready' || hfStatus === 'loading') return hfStatus;
  hfStatus = 'loading';
  hfError = null;
  warmupStartedAt = new Date().toISOString();
  try {
    const { pipeline } = await import('@huggingface/transformers');
    const extractor = await Promise.race([
      pipeline('feature-extraction', 'Xenova/all-MiniLM-L6-v2', { dtype: 'q8' }),
      new Promise((_, reject) => setTimeout(() => reject(new Error('hf model load timeout (45s) — offline?')), 45000)),
    ]);
    hfPipeline = extractor;
    // Precompute normalized canonical slot embeddings
    slotEmbeddings = {};
    for (const slot of CANONICAL_SLOTS) {
      const text = `${slot.slot}: ${slot.desc}. Keywords: ${slot.priors.join(', ')}`;
      const out = await extractor(text, { pooling: 'mean', normalize: true });
      const data = out.data ?? out;
      if (out.dims && out.dims.length === 3) {
        slotEmbeddings[slot.slot] = meanPoolAndNormalize(data, [out.dims[1], out.dims[2]]);
      } else {
        // already pooled+normalized flat vector
        const flat = Float32Array.from(data);
        let norm = 0;
        for (const v of flat) norm += v * v;
        norm = Math.sqrt(norm) || 1;
        slotEmbeddings[slot.slot] = flat.map((v) => v / norm);
      }
    }
    hfStatus = 'ready';
  } catch (err) {
    hfStatus = 'unavailable';
    hfError = err instanceof Error ? err.message : String(err);
    hfPipeline = null;
    slotEmbeddings = null;
  }
  return hfStatus;
}

// ---------- HTML field extraction ----------
function decodeEntities(s) {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function parseAttrs(tagText) {
  const attrs = {};
  const re = /([\w-]+)(?:\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  let m;
  while ((m = re.exec(tagText)) !== null) {
    const key = m[1].toLowerCase();
    if (['input', 'textarea', 'select', 'option', 'label'].includes(key)) continue;
    attrs[key] = decodeEntities(m[3] ?? m[4] ?? m[5] ?? '');
  }
  return attrs;
}

export function extractFormFieldsFromHtml(html) {
  const fields = [];
  if (!html) return fields;

  // Map label[for] -> label text
  const labelFor = {};
  const labelRe = /<label\b([^>]*)>([\s\S]*?)<\/label>/gi;
  let lm;
  while ((lm = labelRe.exec(html)) !== null) {
    const attrs = parseAttrs(lm[1]);
    const text = decodeEntities(lm[2].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
    if (attrs.for) labelFor[attrs.for] = text;
  }

  // inputs (void), textareas, selects — matched as complete chunks so select bodies survive
  const chunkRe = /<input\b[^>]*\/?>|<textarea\b[^>]*>[\s\S]*?<\/textarea>|<select\b[^>]*>[\s\S]*?<\/select>/gi;
  let cm;
  let idx = 0;
  while ((cm = chunkRe.exec(html)) !== null) {
    const chunk = cm[0];
    const tag = /^<input/i.test(chunk) ? 'input' : /^<textarea/i.test(chunk) ? 'textarea' : 'select';
    const openTagEnd = chunk.indexOf('>');
    const attrs = parseAttrs(chunk.slice(0, openTagEnd + 1));
    if (['hidden', 'submit', 'button', 'checkbox', 'radio', 'file'].includes((attrs.type ?? '').toLowerCase())) continue;
    const id = attrs.id ?? attrs.name ?? `field_${idx}`;
    idx++;

    // find nearby label: label for=id first; otherwise wrapping/preceding label text heuristic
    let label = (id && labelFor[id]) || '';
    if (!label && attrs.id && labelFor[attrs.id]) label = labelFor[attrs.id];

    const options = [];
    if (tag === 'select') {
      const optRe = /<option\b([^>]*)>([\s\S]*?)<\/option>/gi;
      let om;
      while ((om = optRe.exec(chunk)) !== null) {
        const oAttrs = parseAttrs(om[1]);
        const text = decodeEntities(om[2].replace(/<[^>]+>/g, '').trim());
        if (text && !/select|choose|pick|--/i.test(text)) options.push(oAttrs.value || text);
      }
    }

    fields.push({
      fieldId: id,
      name: attrs.name ?? '',
      selector: attrs.id ? `#${attrs.id}` : `[name="${attrs.name}"]`,
      domLabel: label,
      placeholder: attrs.placeholder ?? '',
      ariaLabel: attrs['aria-label'] ?? '',
      inputType: tag === 'select' ? 'select' : tag === 'textarea' ? 'textarea' : (attrs.type ?? 'text').toLowerCase(),
      options,
      helperText: '',
      autocomplete: attrs.autocomplete ?? '',
      required: Object.prototype.hasOwnProperty.call(attrs, 'required') || /\*\s*$/.test(label),
    });
  }

  // second pass: pull helper text from small/hint elements with aria-describedby — light heuristic skipped for brevity
  return fields;
}

// ---------- Layer 2: DOM heuristics ----------
function ngrams(str, n = 3) {
  const clean = ` ${str.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ')} `;
  const grams = new Set();
  for (let i = 0; i + n <= clean.length; i++) grams.add(clean.slice(i, i + n));
  return grams;
}

function ngramSimilarity(a, b) {
  const ga = ngrams(a);
  const gb = ngrams(b);
  if (ga.size === 0 || gb.size === 0) return 0;
  let inter = 0;
  for (const g of ga) if (gb.has(g)) inter++;
  return inter / Math.min(ga.size, gb.size);
}

function fieldText(field) {
  return [field.domLabel, field.placeholder, field.ariaLabel, field.name, field.fieldId, field.helperText]
    .filter(Boolean)
    .join(' ')
    .replace(/[_-]/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2');
}

function heuristicScore(field, slot) {
  const text = fieldText(field).toLowerCase();
  let score = 0;

  const idProbe = (field.fieldId + ' ' + field.name).toLowerCase();
  const isOtpField = /\botp\b|verification.?code|6-digit|passcode/.test(idProbe) || /6-digit|verification code|security verification code|one.?time/.test(text);
  if (slot.slot === 'emailOtp' && isOtpField) return 0.97;
  if (/first.?name/.test(text)) {
    if (slot.slot === 'firstName') return 0.96;
    if (slot.slot === 'fullName') return 0.05;
  }
  if (/last.?name|surname|family.?name/.test(text)) {
    if (slot.slot === 'lastName') return 0.96;
    if (slot.slot === 'fullName') return 0.05;
  }
  if (slot.slot !== 'emailOtp' && isOtpField && /otp_entry|\botp\b/.test(idProbe)) {
    // true otp inputs should not be stolen by email/name slots even though labels mention email
    score -= 0.25;
  }

  // direct prior keyword hits
  for (const prior of slot.priors) {
    if (text.includes(prior)) {
      score = Math.max(score, 0.55 + Math.min(0.3, prior.length / 60));
    }
    const sim = ngramSimilarity(text, prior);
    score = Math.max(score, sim * 0.75);
  }

  // input type priors
  if (slot.types.includes(field.inputType)) {
    if (slot.slot === 'email' && field.inputType === 'email') score = Math.max(score, 0.92);
    else if (slot.slot === 'phone' && field.inputType === 'tel') score = Math.max(score, 0.9);
    else if (['linkedInUrl', 'portfolioUrl'].includes(slot.slot) && field.inputType === 'url') score = Math.max(score, 0.55);
    else score += 0.05;
  }

  // autocomplete priors
  if (field.autocomplete) {
    const ac = field.autocomplete.toLowerCase();
    if (slot.slot === 'email' && ac === 'email') score = 0.97;
    if (slot.slot === 'phone' && ac.includes('tel')) score = 0.95;
    if (slot.slot === 'firstName' && ac === 'given-name') score = 0.95;
    if (slot.slot === 'lastName' && ac === 'family-name') score = 0.95;
    if (slot.slot === 'fullName' && ac === 'name') score = 0.95;
    if (slot.slot === 'location' && ac.includes('address')) score = Math.max(score, 0.8);
  }

  // select option fuzzy matching
  if (field.inputType === 'select' && field.options.length > 0) {
    const optText = field.options.join(' ').toLowerCase();
    if (slot.slot === 'workMode' && /remote|hybrid|on-?site/.test(optText)) score = Math.max(score, 0.93);
    if ((slot.slot === 'workAuthorization' || slot.slot === 'sponsorship') && /yes|no/.test(optText)) {
      // disambiguate auth vs sponsorship by label
      if (/sponsor|visa/.test(text)) {
        if (slot.slot === 'sponsorship') score = Math.max(score, 0.9);
      } else if (/auth|eligib|legally|right to work/.test(text)) {
        if (slot.slot === 'workAuthorization') score = Math.max(score, 0.93);
      } else if (slot.slot === 'workAuthorization') {
        score = Math.max(score, 0.5);
      }
    }
    if (slot.slot === 'yearsExperience' && /\d/.test(optText)) score = Math.max(score, 0.6);
  }

  // Type compatibility prior. Fuzzy trigrams can otherwise steal unrelated
  // textarea screening questions (classic example: "Tell us..." matching the
  // very short phone prior "tel"). Keep strong explicit signals (autocomplete,
  // exact input type) intact, but force weak cross-type matches into review.
  if (!slot.types.includes(field.inputType) && score < 0.8) {
    score *= 0.55;
  }

  return Math.min(score, 0.99);
}

// ---------- value resolution ----------
function resolveSlotValue(slot, profile, job) {
  const p = profile ?? {};
  switch (slot) {
    case 'fullName': return p.fullName ?? '';
    case 'firstName': return (p.fullName ?? '').split(' ')[0] ?? '';
    case 'lastName': return (p.fullName ?? '').split(' ').slice(1).join(' ');
    case 'email': return p.email ?? '';
    case 'phone': return p.phone ?? '';
    case 'location': return p.location ?? '';
    case 'linkedInUrl': return p.linkedInUrl ?? '';
    case 'portfolioUrl': return p.portfolioUrl ?? '';
    case 'headline': return p.headline ?? '';
    case 'yearsExperience': return p.yearsExperience ? String(p.yearsExperience) : '';
    case 'desiredSalary': return p.expectedCtc ?? (p.minSalary ? String(p.minSalary) : '');
    case 'currentSalary': return p.currentCtc ?? '';
    case 'noticePeriod': return p.noticePeriod ?? '';
    case 'workMode': {
      const wm = p.workMode ?? 'any';
      return wm === 'any' ? 'Remote' : wm.charAt(0).toUpperCase() + wm.slice(1);
    }
    case 'workAuthorization': return p.workAuthorization ?? 'Yes';
    case 'sponsorship': return 'No';
    case 'education': return p.education ?? '';
    case 'skills': return (p.skills ?? []).slice(0, 10).join(', ');
    case 'coverNote': return job?.tailoredCoverNote ?? `I'm excited to apply for the ${job?.title ?? 'role'} and believe my background is a strong match.`;
    case 'whyCompany': return `I'm drawn to ${job?.company ?? 'your company'}'s mission and engineering culture, and the ${job?.title ?? 'role'} aligns precisely with where I deliver the most impact.`;
    case 'emailOtp': return '[DEFERRED -> DBOS EMAIL OTP GATE]';
    default: return '';
  }
}

function resolveSelectOption(field, rawValue) {
  if (!rawValue) return field.options[0] ?? '';
  const v = rawValue.toLowerCase();
  const exact = field.options.find((o) => o.toLowerCase() === v || o.toLowerCase().includes(v) || v.includes(o.toLowerCase()));
  if (exact) return exact;
  if (/yes/.test(v)) return field.options.find((o) => /yes/i.test(o)) ?? field.options[0];
  if (/no/.test(v)) return field.options.find((o) => /^no$/i.test(o) || /no/i.test(o)) ?? field.options[0];
  return field.options[0] ?? rawValue;
}

// ---------- human-input memory ----------
export function normalizeQuestionLabel(label) {
  return String(label ?? '')
    .toLowerCase()
    .replace(/[*]+/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function rememberedAnswerForField(field, profile) {
  const memory = profile?.humanInputMemory ?? profile?.humanInputAnswers ?? null;
  if (!memory || typeof memory !== 'object') return null;
  const candidates = [field.domLabel, field.ariaLabel, field.placeholder, field.name, field.fieldId]
    .map(normalizeQuestionLabel)
    .filter(Boolean);
  const normalizedEntries = Object.entries(memory).map(([key, value]) => [normalizeQuestionLabel(key), value, key]);
  for (const candidate of candidates) {
    const exact = normalizedEntries.find(([key]) => key === candidate);
    if (exact) return { key: exact[2] ?? candidate, value: exact[1] };
  }
  // Recruiters often add punctuation or a company-specific prefix. A containment
  // match is safe here because keys are normalized whole question labels.
  for (const candidate of candidates) {
    const partial = normalizedEntries.find(([key]) => key.length >= 12 && (candidate.includes(key) || key.includes(candidate)));
    if (partial) return { key: partial[2] ?? candidate, value: partial[1] };
  }
  return null;
}

function memoryAnswerValue(hit) {
  if (!hit) return '';
  const value = hit.value;
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') return String(value.answer ?? value.value ?? '');
  return String(value ?? '');
}

function isQuestionLikeFreeText(field) {
  if (!['textarea', 'text'].includes(field.inputType)) return false;
  const label = [field.domLabel, field.ariaLabel, field.placeholder].filter(Boolean).join(' ').trim();
  if (!label) return false;
  return /[?]\s*$/.test(label) || /^(why|how|what|tell us|describe|explain|walk us)\b/i.test(label) || /screening question/i.test(label);
}

// ---------- main analyzer ----------
export async function analyzeAndMapForm({ fields, html, profile, job }) {
  const started = performance.now();
  const inputFields = fields ?? (html ? extractFormFieldsFromHtml(html) : []);
  const hfReady = hfStatus === 'ready' && hfPipeline && slotEmbeddings;

  // Optionally embed all fields in one batch when HF is ready
  let fieldEmbeddings = null;
  if (hfReady) {
    try {
      fieldEmbeddings = [];
      for (const field of inputFields) {
        const text = fieldText(field) + (field.options.length ? ` options: ${field.options.join(', ')}` : '');
        const out = await hfPipeline(text, { pooling: 'mean', normalize: true });
        const data = out.data ?? out;
        let vec;
        if (out.dims && out.dims.length === 3) {
          vec = meanPoolAndNormalize(data, [out.dims[1], out.dims[2]]);
        } else {
          const flat = Float32Array.from(data);
          let norm = 0;
          for (const v of flat) norm += v * v;
          norm = Math.sqrt(norm) || 1;
          vec = flat.map((v) => v / norm);
        }
        fieldEmbeddings.push(vec);
      }
    } catch {
      fieldEmbeddings = null;
    }
  }

  const usedSlots = new Set();
  const mappings = inputFields.map((field, fi) => {
    const memoryHit = rememberedAnswerForField(field, profile);
    if (memoryHit) {
      return {
        fieldId: field.fieldId,
        name: field.name,
        selector: field.selector,
        domLabel: field.domLabel,
        inputType: field.inputType,
        options: field.options,
        required: Boolean(field.required),
        matchedSlot: 'humanMemory',
        memoryKey: memoryHit.key,
        confidence: 95,
        confidence01: 0.95,
        method: 'human-input-memory',
        valueToFill: memoryAnswerValue(memoryHit),
        reasoning: `Previously answered human-input memory matched normalized question "${memoryHit.key}"; reused as grounded evidence (95%).`,
      };
    }

    const scored = CANONICAL_SLOTS.map((slot) => {
      const heuristic = heuristicScore(field, slot);
      let hf = 0;
      if (fieldEmbeddings && fieldEmbeddings[fi]) {
        hf = Math.max(0, cosine(fieldEmbeddings[fi], slotEmbeddings[slot.slot]));
      }
      // combine: when both available, weight HF semantic 55% + heuristic 45%; hf alone scaled; heuristic alone
      let combined;
      let method;
      if (fieldEmbeddings && heuristic > 0.5) {
        combined = hf * 0.55 + heuristic * 0.45;
        method = 'hybrid-hf+dom';
      } else if (fieldEmbeddings && hf > heuristic) {
        combined = hf * 0.85 + heuristic * 0.15;
        method = 'hf-onnx-embedding';
      } else {
        combined = heuristic;
        method = fieldEmbeddings ? 'hybrid-hf+dom' : 'dom-heuristic';
      }
      // penalty for slot already claimed
      if (usedSlots.has(slot.slot)) combined *= 0.4;
      return { slot: slot.slot, combined, heuristic, hf, method };
    });

    scored.sort((a, b) => b.combined - a.combined);
    const best = scored[0];
    const confidence = Math.round(Math.min(0.99, best.combined) * 100);

    if (confidence >= 35) usedSlots.add(best.slot);

    let valueToFill = confidence >= 35 ? resolveSlotValue(best.slot, profile, job) : '';
    if (field.inputType === 'select' && valueToFill) {
      valueToFill = resolveSelectOption(field, valueToFill);
    }

    const reasoning =
      best.method === 'dom-heuristic'
        ? `DOM heuristics: type="${field.inputType}" + label/keyword n-gram match against "${best.slot}" priors (score ${(best.heuristic * 100).toFixed(0)}%)`
        : `HF ONNX embedding cosine ${(best.hf * 100).toFixed(0)}% fused with DOM prior ${(best.heuristic * 100).toFixed(0)}%`;

    return {
      fieldId: field.fieldId,
      name: field.name,
      selector: field.selector,
      domLabel: field.domLabel,
      inputType: field.inputType,
      options: field.options,
      required: Boolean(field.required),
      matchedSlot: confidence >= 35 ? best.slot : null,
      confidence,
      method: best.method,
      valueToFill,
      reasoning,
    };
  });

  let portal = job?.portal ?? job?.source ?? 'unknown';
  try {
    if (job?.url) portal = new URL(job.url).hostname.replace(/^www\./, '') || portal;
  } catch {
    // relative sandbox URLs keep the source/portal label
  }

  for (const mapping of mappings) {
    if (mapping.matchedSlot && mapping.matchedSlot !== 'humanMemory' && mapping.confidence < 55) {
      logLowConfidenceMapping({
        fieldId: mapping.fieldId,
        label: mapping.domLabel || mapping.name || mapping.fieldId,
        portal,
        jobUrl: job?.url ?? '',
        confidence: mapping.confidence,
        matchedSlot: mapping.matchedSlot,
        method: mapping.method,
      });
    }
  }

  const humanInputRequired = [];
  for (const field of inputFields) {
    const mapping = mappings.find((m) => m.fieldId === field.fieldId);
    const label = field.domLabel || field.ariaLabel || field.placeholder || field.name || field.fieldId;
    if (mapping?.matchedSlot !== 'humanMemory' && field.required && (mapping?.confidence ?? 0) < 55) {
      humanInputRequired.push({
        fieldId: field.fieldId,
        label,
        kind: 'low-confidence-required',
        confidence: mapping?.confidence ?? 0,
        inputType: field.inputType,
      });
    } else if (mapping?.matchedSlot && mapping.matchedSlot !== 'humanMemory' && field.required && !mapping.valueToFill) {
      // honest gap: we KNOW what the field asks (high-confidence slot) but the
      // profile carries no canonical answer — never silently submit empty;
      // surface it at the human gate so the saved answer enriches memory.
      humanInputRequired.push({
        fieldId: field.fieldId,
        label,
        kind: 'missing-canonical-value',
        confidence: mapping.confidence,
        inputType: field.inputType,
        matchedSlot: mapping.matchedSlot,
      });
    } else if (!mapping?.matchedSlot && isQuestionLikeFreeText(field)) {
      humanInputRequired.push({
        fieldId: field.fieldId,
        label,
        kind: 'unmapped-screening-question',
        confidence: mapping?.confidence ?? 0,
        inputType: field.inputType,
      });
    }
  }

  const matched = mappings.filter((m) => m.matchedSlot);
  const coveragePct = inputFields.length > 0 ? Math.round((matched.length / inputFields.length) * 100) : 0;
  const avgConfidence = matched.length > 0 ? Math.round(matched.reduce((n, m) => n + m.confidence, 0) / matched.length) : 0;
  const inferenceMs = Math.round(performance.now() - started);

  const stagehandActionPlan = matched.map((m) => ({
    action: 'fill',
    selector: m.selector,
    slot: m.matchedSlot,
    value: m.valueToFill,
    confidence: m.confidence,
  }));

  return {
    modelStatus: hfReady ? 'hf-onnx-ready' : hfStatus === 'loading' ? 'hf-loading' : 'dom-heuristic-only',
    mappings,
    coveragePct,
    avgConfidence,
    lowConfidenceFields: mappings.filter((m) => m.matchedSlot && m.confidence < 55).map((m) => m.fieldId),
    humanInputRequired,
    confidenceThreshold01: 0.55,
    stagehandActionPlan,
    inferenceMs,
  };
}
