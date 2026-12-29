import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { HIRING_SCHEMA_SQL, migrateHiringDb } from './schema.mjs';
import { matchResume, findEvidence, evaluateGates, evidenceQuote } from './match.mjs';
import { nameKey, extractContacts, decideIdentity, guessName } from './identity.mjs';

const Database = createRequire(import.meta.url)('better-sqlite3');
const now = '2026-01-01T00:00:00.000Z';
const open = () => { const db = new Database(':memory:'); migrateHiringDb(db); return db; };

describe('hiring schema', () => {
  it('migrates once and is safe to run again', () => {
    const db = open(); migrateHiringDb(db);
    expect(db.pragma('user_version', { simple: true })).toBe(3);
  });
  it('upgrades v1 submissions without losing existing rows', () => {
    const db = new Database(':memory:');
    db.exec(HIRING_SCHEMA_SQL);
    db.pragma('user_version = 1');
    db.exec(`INSERT INTO clients VALUES('cl','C',NULL,'${now}','${now}');
      INSERT INTO projects(id,clientId,name,createdAt,updatedAt) VALUES('p','cl','P','${now}','${now}');
      INSERT INTO requisitions(id,projectId,title,jdText,createdAt,updatedAt) VALUES('r','p','T','J','${now}','${now}');
      INSERT INTO candidates(id,displayName,nameKey,createdAt,updatedAt) VALUES('c','A','a','${now}','${now}');
      INSERT INTO submissions(id,candidateId,requisitionId,stage,isOwner,submittedAt,updatedAt)
        VALUES('s','c','r','received',1,'${now}','${now}');`);
    migrateHiringDb(db);
    expect(db.pragma('user_version', { simple: true })).toBe(3);
    expect(db.prepare("SELECT id, ownerReason FROM submissions WHERE id = 's'").get()).toEqual({ id: 's', ownerReason: null });
  });
  it('keeps the audit log append-only and the text index in sync', () => {
    const db = open();
    db.prepare("INSERT INTO audit_log(at,action,entityType,entityId) VALUES (?,'x','y','z')").run(now);
    expect(() => db.prepare('DELETE FROM audit_log').run()).toThrow(/append-only/);
    expect(() => db.prepare("UPDATE audit_log SET action='q'").run()).toThrow(/append-only/);
    db.prepare("INSERT INTO candidates(id,displayName,nameKey,createdAt,updatedAt) VALUES ('c','A','a',?,?)").run(now, now);
    db.prepare("INSERT INTO documents(id,candidateId,sha256,fileName,fileType,text,createdAt) VALUES ('d','c','h','f','pdf','kafka streams',?)").run(now);
    const count = () => db.prepare("SELECT count(*) n FROM documents_fts WHERE documents_fts MATCH 'kafka'").get().n;
    expect(count()).toBe(1);
    db.prepare("DELETE FROM candidates WHERE id='c'").run();
    expect(count()).toBe(0);
  });
  it('allows one owner and one submission per vendor for a candidate and JD', () => {
    const db = open();
    db.exec(`INSERT INTO clients VALUES('cl','C',NULL,'${now}','${now}');
      INSERT INTO projects(id,clientId,name,createdAt,updatedAt) VALUES('p','cl','P','${now}','${now}');
      INSERT INTO requisitions(id,projectId,title,jdText,createdAt,updatedAt) VALUES('r','p','T','J','${now}','${now}');
      INSERT INTO vendors(id,name,createdAt,updatedAt) VALUES('v1','V1','${now}','${now}'),('v2','V2','${now}','${now}');
      INSERT INTO candidates(id,displayName,nameKey,createdAt,updatedAt) VALUES('c','A','a','${now}','${now}');`);
    const add = db.prepare("INSERT INTO submissions(id,candidateId,requisitionId,vendorId,isOwner,submittedAt,updatedAt) VALUES (?,'c','r',?,?,?,?)");
    add.run('s1', 'v1', 1, now, now);
    expect(() => add.run('s2', 'v2', 1, now, now)).toThrow(/UNIQUE/);
    add.run('s2', 'v2', 0, now, now);
    expect(() => add.run('s3', 'v2', 0, now, now)).toThrow(/UNIQUE/);
  });
});

describe('matching', () => {
  const text = 'Asha Rao\nSkills: Go, Java, React\nMoved services to K8s on AWS.\nReady to go anywhere; led ongoing governance.';
  it('quotes the exact resume line', () => {
    const r = matchResume({ text, requirements: [{ skill: 'Kubernetes', level: 'must' }, { skill: 'Terraform', level: 'nice' }] });
    expect(r.score).toBe(75);
    expect(r.items[0].evidence[0]).toMatchObject({ line: 3, term: 'k8s' });
    expect(r.notFound).toEqual(['Terraform']);
    for (const i of r.items) for (const e of i.evidence) expect(text.split('\n')[e.line - 1]).toContain(e.quote);
  });
  it('does not take ordinary words or longer names as skills', () => {
    expect(findEvidence('Ready to go anywhere', 'Go')).toEqual([]);
    expect(findEvidence('JavaScript developer', 'Java')).toEqual([]);
    expect(findEvidence('C++ and C#', 'C')).toEqual([]);
    expect(findEvidence(text, 'Go')[0].line).toBe(2);
    expect(findEvidence('Built in C++.', 'C++')).toHaveLength(1);
    expect(findEvidence('Uses .NET daily', '.NET')).toHaveLength(1);
  });
  it('has no score without requirements and never fails on missing facts', () => {
    expect(matchResume({ text, requirements: [] }).score).toBeNull();
    const max = { amount: 50, currency: 'USD', period: 'hour' };
    expect(evaluateGates({ maxRate: max }, {}, null).status).toBe('unknown');
    expect(evaluateGates({ maxRate: max }, {}, { amount: 40, currency: 'INR', period: 'hour' }).status).toBe('unknown');
    expect(evaluateGates({ maxRate: max }, {}, { amount: 60, currency: 'USD', period: 'hour' }).status).toBe('fail');
  });
});

describe('identity', () => {
  it('merges only when a contact and the name both agree', () => {
    const a = { id: '1', nameKey: nameKey('Asha Rao'), email: 'a@x.com', phoneKey: null };
    const inc = (name: string, email: string | null) => ({ nameKey: nameKey(name), email, phoneKey: null });
    expect(decideIdentity(inc('Rao, Asha', 'a@x.com'), [a]).action).toBe('attach');
    expect(decideIdentity(inc('Ben Li', 'a@x.com'), [a]).reason).toBe('same-contact-different-name');
    expect(decideIdentity(inc('Asha Rao', 'b@x.com'), [a]).action).toBe('review');
    expect(decideIdentity(inc('Ben Li', null), []).action).toBe('create');
  });
  it('reads contacts and ignores year ranges', () => {
    expect(extractContacts('A@X.com\n+91 98765 43210')).toEqual({ email: 'a@x.com', phoneKey: '9876543210' });
    // pdf extraction artifacts insert whitespace around the at-sign — the exact
    // shape observed in a real extracted resume (aram010522 @gmail.com)
    expect(extractContacts('Name\naram010522 @gmail.com\nCity').email).toBe('aram010522@gmail.com');
    // repair-only matches must prove themselves: pure-alpha local parts on
    // unknown domains stay null (a missed email degrades to review queue —
    // safe; a false email merges distinct people — unsafe)
    expect(extractContacts('Name\nuser@ example.com').email).toBeNull();
    expect(extractContacts('Name\nuser-2@ example.com').email).toBe('user-2@example.com');
    // …but a job-title at-sign must not become an email — that false signal
    // would merge distinct people in identity resolution
    expect(extractContacts('Senior Engineer @ Acme Corp since 2019').email).toBeNull();
    expect(extractContacts('Engineer @ example.org').email).toBeNull();
    expect(extractContacts('Contact me\njohn @gmail.com').email).toBe('john@gmail.com');
    // the candidate's own header email wins even when it needs repair and a
    // referee's clean address appears deeper in the document
    const headerWins = extractContacts('Candidate Name\naram010522 @gmail.com\nExperience\nReferences: referee@corp.example');
    expect(headerWins.email).toBe('aram010522@gmail.com');
    // headline at-signs are not addresses — even hyphenated titles, even
    // when a real email's suffix could alias them, even when they share a
    // line with an intact address
    expect(extractContacts('Co-Founder @ acme.io\njane9@example.com').email).toBe('jane9@example.com');
    expect(extractContacts('Engineer @ acme.io\njane.engineer@acme.io').email).toBe('jane.engineer@acme.io');
    expect(extractContacts('Reach me @ jane.doe@example.com').email).toBe('jane.doe@example.com');
    expect(extractContacts('Acme 2019 - 2023').phoneKey).toBeNull();
  });
  it('guesses a name from the first six eligible lines or falls back to the filename', () => {
    expect(guessName('Resume Profile\nAsha Rao\nSkills: React', 'candidate.txt')).toBe('Asha Rao');
    expect(guessName('Senior2025\nContact: a@b.com', 'asha_rao-final.pdf')).toBe('asha rao final');
  });


  it('does not throw on requirement names that shadow Object members', () => {
    // 'constructor' reads Object.prototype.constructor off a plain object —
    // spreading it used to kill the whole matching run
    expect(() => findEvidence('Skills: construction, contractor\nBuilt things', 'Constructor')).not.toThrow();
    expect(() => findEvidence('text', 'toString')).not.toThrow();
  });
});

describe('extractContacts adversarial scaling', () => {
  it('scans long alphanumeric runs in linear time — no regex blowup', () => {
    // regression: unbounded quantifiers in EMAIL_RE consumed the whole run at
    // every scan position — a 500KB upload blocked the event loop for minutes
    const big = 'A'.repeat(200_000);
    const t0 = Date.now();
    extractContacts(big);
    expect(Date.now() - t0).toBeLessThan(2000);
  });

  it('still extracts emails after bounding', () => {
    const result = extractContacts('Contact me at priya.sharma@example.com for details');
    expect(result.email).toBe('priya.sharma@example.com');
  });
});

describe('email token boundary correctness', () => {
  it('rejects over-long local parts instead of accepting a clipped suffix', () => {
    // 65-char local part: not an email, and extracting its 64-char suffix
    // would attach the document to a wrong candidate
    const overlong = 'a'.repeat(65) + '@example.com';
    expect(extractContacts(`contact ${overlong} here`).email).toBeNull();
  });

  it('accepts a local part at exactly the RFC 64-char boundary', () => {
    const exact = 'a'.repeat(64) + '@example.com';
    expect(extractContacts(`contact ${exact} here`).email).toBe(exact);
  });

  it('does not clip a domain that continues past the repair window', () => {
    // padding pushes the domain start beyond 400 chars after the @ — a
    // clipped suffix-domain is never a real address
    const padded = 'user@ ' + 'x'.repeat(410) + 'example.com';
    expect(extractContacts(padded).email).toBeNull();
  });
});

describe('evidenceQuote windows', () => {
  it('centers on the boundary-matched term, not a substring decoy', () => {
    const line = 'Skills: JavaScript, TypeScript, ' + 'x'.repeat(200) + ' Java, Kotlin, ' + 'y'.repeat(200);
    const q = evidenceQuote(line, 'Java');
    // the window must contain the standalone Java occurrence that earned the
    // match — substring centering landed on 'JavaScript' and omitted it
    expect(/(^|[^a-zA-Z])Java(,|\s|$)/.test(q.replace(/…/g, ' '))).toBe(true);
  });

  it('never drops the term when aligning to whitespace', () => {
    // a long spaceless prefix used to make forward alignment jump past the term
    const line = 'A'.repeat(200) + ' Python ' + 'B'.repeat(300);
    expect(evidenceQuote(line, 'Python')).toContain('Python');
  });

  it('emits only whole tokens at the window edges', () => {
    // a mid-token clip left email fragments that survived redaction — edges
    // must align outward so redaction always sees complete shapes
    const email = 'bob.smith@example.com';
    const line = 'Z'.repeat(100) + ' ' + email + ' ' + 'W'.repeat(400) + ' Kubernetes ' + 'Q'.repeat(100);
    const q = evidenceQuote(line, 'Kubernetes', 40);
    const inner = q.replace(/^…/, '').replace(/…$/, '');
    if (inner.includes('@')) expect(inner).toContain(email);
    // no edge may be a fragment of a longer token
    const first = inner.split(' ')[0];
    const last = inner.split(' ').at(-1);
    expect(line.includes(' ' + first + ' ') || line.startsWith(first + ' ')).toBe(true);
    expect(line.includes(' ' + last + ' ') || line.endsWith(' ' + last)).toBe(true);
  });


  it('never leaks a fragment of a phone split across the window edge', () => {
    // phones span whitespace-separated digit groups — a fragment under the
    // 8-digit redaction floor must never survive in the quote
    const phone = '+91 98450 12345';
    const line = 'Kubernetes ' + 'x '.repeat(150) + phone + ' backend engineer ' + 'y '.repeat(100);
    const q = evidenceQuote(line, 'backend', 60);
    const groups = ['98450', '12345'];
    const present = groups.filter((g) => q.includes(g));
    expect(present.length === 0 || q.includes(phone)).toBe(true);
    // fully inside the window the phone stays whole (redaction handles it)
    expect(evidenceQuote(line, 'backend', 160)).toContain(phone);
  });

  it('passes short lines through unchanged', () => {
    expect(evidenceQuote('short line', 'line')).toBe('short line');
  });
});

describe('nameKey joiner normalization', () => {
  it('keys a name identically with and without orthographic joiners', () => {
    // Persian/Arabic-script names appear both with and without ZWNJ depending
    // on the authoring tool — they must resolve to one candidate, not two
    const withJoiner = nameKey('نام\u200cهای علی');
    const without = nameKey('نامهای علی');
    expect(withJoiner).toBe(without);
    // and the joiner must not split the word into false tokens
    expect(withJoiner.split(' ')).toHaveLength(2);
  });
});
