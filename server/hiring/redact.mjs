// One shared contact-redaction implementation for every hide-names surface.
// The digit floor differs by shape: a run split by phone punctuation or
// whitespace is phone-shaped at 7+ total digits (grouped local numbers and
// split fragments), while a bare contiguous run only redacts at 10+ — bare
// metrics like "12000000 users" are recruiting signal, not contact data.
// Dates survive via the semantic exemptions: real calendar shapes are never
// phone numbers.

const PHONE_SHAPED = /\+?\d[\d\s().-]{4,16}\d/g;

function isCalendarShape(t) {
  if (/^(19|20)\d{2}\s*[-–]\s*(19|20)\d{2}$/.test(t)) return true;
  if (/^(19|20)\d{2}[-.\/](0[1-9]|1[0-2])([-.\/](0[1-9]|[12]\d|3[01]))?$/.test(t)) return true;
  if (/^(0?[1-9]|[12]\d|3[01])\/(0?[1-9]|1[0-2])\/\d{2,4}$/.test(t)) return true;
  if (/^(0?[1-9]|1[0-2])-(0?[1-9]|[12]\d|3[01])-(19|20)\d{2}$/.test(t)) return true;
  if (/^(0?[1-9]|[12]\d|3[01])-(0?[1-9]|1[0-2])-(19|20)\d{2}$/.test(t)) return true;
  return false;
}

export function redactPhones(value) {
  return String(value ?? '').replace(PHONE_SHAPED, (m) => {
    const digits = m.replace(/\D/g, '');
    if (digits.length > 15) return m;
    const separated = /[\s().-]/.test(m) || m.startsWith('+');
    const floor = separated ? 7 : 10;
    if (digits.length < floor) return m;
    if (isCalendarShape(m.trim())) return m;
    return '[redacted]';
  });
}

export function redactContactsText(value) {
  const emails = String(value ?? '').replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted]');
  return redactPhones(emails);
}
