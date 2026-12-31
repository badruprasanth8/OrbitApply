/** client mirror of server/jobs/normalize.mjs decode/strip — rows ingested
 * before the ingestion-side fix carry literal entity junk ('&lt;p&gt;') in
 * their stored descriptions. decoding at the render layer is xss-safe: react
 * escapes output either way, so a decoded '<' renders as text, never markup. */
const NAMED: Record<string, string> = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—',
  hellip: '…', bull: '•', middot: '·', copy: '©', reg: '®', trade: '™', euro: '€', pound: '£',
};

export function decodeHtmlEntities(text: string): string {
  if (!text || text.indexOf('&') === -1) return text || '';
  return String(text).replace(/&(#[0-9]{1,6}|#x[0-9a-fA-F]{1,5}|[a-zA-Z]{2,10});/g, (m, body) => {
    if (body[0] === '#') {
      const cp = body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return cp >= 32 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    return Object.prototype.hasOwnProperty.call(NAMED, body) ? NAMED[body] : m;
  });
}

const HTML_TAG_RE = /<\/?(?:p|div|span|br|hr|b|i|em|strong|u|ul|ol|li|h[1-6]|a|img|table|thead|tbody|tr|td|th|section|article|header|footer|nav|blockquote|pre|code|figure|figcaption|dl|dt|dd|small|sub|sup|font|center|mark|wbr|abbr|time|details|summary|kbd|ins|del)(?=[\s/>])[^>]*>/gi;
const HTML_COMMENT_RE = /<!--[\s\S]*?-->/g;

export function displayJobDescription(text: string): string {
  return decodeHtmlEntities(text || '').replace(HTML_COMMENT_RE, ' ').replace(HTML_TAG_RE, ' ').replace(/\s+/g, ' ').trim();
}
