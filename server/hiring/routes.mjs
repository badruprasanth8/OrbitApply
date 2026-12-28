import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { extractJobDetailsFromJd } from '../ai/jdCurator.mjs';
import { HIRING_SCHEMA_VERSION } from './schema.mjs';
import { audit, closeHiringDb, dataDir, getHiringDb, hiringDbPath, hiringStatus, HiringUnavailableError, newId, now } from './store.mjs';
import { decideIdentity, extractContacts, guessName, nameKey } from './identity.mjs';
import { extractTextFromFile } from '../services/resumeFileExtractor.mjs';
import { ENGINE_VERSION, matchResume } from './match.mjs';
import { explainMatch, redactExplanation } from './explain.mjs';
import { buildRequisitionAnalytics, explainPool } from './analytics.mjs';

class HiringRouteError extends Error {
  constructor(status, code, error) {
    super(error);
    this.status = status;
    this.code = code;
  }
}

const fail = (status, code, error) => { throw new HiringRouteError(status, code, error); };
const notFound = () => fail(404, 'not-found', 'record not found');
const nameSchema = z.string().trim().min(1).max(200);
const statusSchema = z.enum(['active', 'on_hold', 'closed']);
const jdStatusSchema = z.enum(['draft', 'open', 'on_hold', 'filled', 'closed']);
const requirementSchema = z.object({
  skill: z.string().trim().min(1).max(60),
  level: z.enum(['must', 'nice']),
  aliases: z.array(z.string().trim().min(1).max(60)).max(5).optional(),
});
const gatesSchema = z.object({
  maxRate: z.object({
    amount: z.number().positive(),
    currency: z.string().trim().min(1).max(10),
    period: z.enum(['hour', 'day', 'month', 'year']),
  }).optional(),
  workAuthorization: z.array(z.string().trim().min(1)).optional(),
  locations: z.array(z.string().trim().min(1)).optional(),
  availableBy: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});
const rateSchema = z.object({
  amount: z.number().positive(),
  currency: z.string().trim().min(1).max(10),
  period: z.enum(['hour', 'day', 'month', 'year']),
});

function parseCursor(cursor) {
  if (!cursor) return null;
  try {
    const value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    // the first element is null for rows whose sort key is a null timestamp
    // (no active resume in upload-date orderings) — only the tie-break id is
    // always a string
    if (!Array.isArray(value) || value.length !== 2 || typeof value[1] !== 'string'
      || (value[0] !== null && typeof value[0] !== 'string')) throw new Error();
    return value;
  } catch {
    fail(400, 'invalid', 'invalid cursor');
  }
}

function encodeCursor(row) {
  return Buffer.from(JSON.stringify([row.name, row.id])).toString('base64url');
}

// Expiry is stored in SQLite datetime('now') format ('YYYY-MM-DD HH:MM:SS', UTC) so SQL
// can compare it parameter-free in every read path; the API accepts/returns ISO strings.
function toSqliteUtc(input) {
  const date = new Date(input);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

function fromSqliteUtc(value) {
  return value ? `${value.replace(' ', 'T')}Z` : null;
}

const ACTIVE_DOC_SQL = "(expiresAt IS NULL OR expiresAt > datetime('now'))";

function route(label, handler) {
  return async (req, res) => {
    try {
      await handler(req, res);
    } catch (error) {
      if (res.headersSent) return;
      if (error instanceof HiringUnavailableError) {
        return res.status(503).json({ ok: false, code: 'hiring-unavailable', error: error.message });
      }
      if (error instanceof HiringRouteError) {
        return res.status(error.status).json({ ok: false, code: error.code, error: error.message });
      }
      if (error instanceof z.ZodError) {
        return res.status(400).json({ ok: false, code: 'invalid', error: error.issues.map((issue) => issue.message).join('; ') });
      }
      console.error(`[hiring] ${label} failed:`, error instanceof Error ? error.stack ?? error.message : error);
      return res.status(500).json({ ok: false, code: 'internal', error: error instanceof Error ? error.message : 'request failed' });
    }
  };
}

function body(schema, req) {
  const parsed = schema.safeParse(req.body);
  if (!parsed.success) {
    fail(400, 'invalid', parsed.error.issues.map((issue) => issue.message).join('; '));
  }
  return parsed.data;
}

function idParam(req) {
  if (!/^[A-Za-z0-9_-]{1,120}$/.test(req.params.id)) fail(400, 'invalid', 'invalid id');
  return req.params.id;
}

function requireParent(db, table, id) {
  if (!db.prepare(`SELECT id FROM ${table} WHERE id = ?`).get(id)) notFound();
}

function pagedList(db, { table, filters, cursor, limit, includeArchived }) {
  const clauses = [];
  const values = [];
  for (const [sql, value] of filters) {
    if (value !== undefined && value !== '') {
      clauses.push(sql);
      values.push(value);
    }
  }
  if (!includeArchived) clauses.push('archivedAt IS NULL');
  const after = parseCursor(cursor);
  if (after) {
    clauses.push('(name COLLATE NOCASE > ? OR (name COLLATE NOCASE = ? AND id > ?))');
    values.push(after[0], after[0], after[1]);
  }
  const rows = db.prepare(`SELECT * FROM ${table} ${clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''}
    ORDER BY name COLLATE NOCASE, id LIMIT ?`).all(...values, limit + 1);
  const hasMore = rows.length > limit;
  const items = rows.slice(0, limit);
  return { items, nextCursor: hasMore ? encodeCursor(items.at(-1)) : null };
}

function listParams(req) {
  const limit = Number(req.query.limit ?? 50);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) fail(400, 'invalid', 'limit must be between 1 and 100');
  return { q: String(req.query.q ?? '').trim(), cursor: String(req.query.cursor ?? ''), limit, includeArchived: req.query.includeArchived === '1' };
}

function auditStructureChange(db, type, id, action, fields) {
  audit(db, `${type}.${action}`, type, id, { fields });
}

function csvCell(value) {
  let cell = String(value ?? '');
  if (/^[=+\-@]/.test(cell)) cell = `'${cell}`;
  return `"${cell.replaceAll('"', '""')}"`;
}

function csvDocument(headers, rows) {
  return [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
}

function redactContacts(text) {
  let value = String(text ?? '').replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted]');
  const phones = [...value.matchAll(/\+?\d[\d\s().-]{8,16}\d/g)].filter((match) => {
    const digits = match[0].replace(/\D/g, '');
    return digits.length >= 10 && digits.length <= 15;
  }).map((match) => match[0]);
  for (const phone of phones) value = value.replace(phone, '[redacted]');
  return value;
}

export function candidateLabel(id) {
  return `Candidate ${String(id).replace(/^cand_/, '').slice(0, 8)}`;
}

function redactCandidateName(text, displayName) {
  let value = redactContacts(text);
  const tokens = String(displayName ?? '').split(/[^\p{L}]+/u)
    .filter((token) => /\p{L}/u.test(token) && token.length >= 1);
  for (const token of tokens) {
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    value = value.replace(new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, 'giu'), '[redacted]');
  }
  return value;
}

function matchGateRank(status) {
  return status === 'fail' ? 2 : 0;
}

function buildMatchInput(candidate, requisition) {
  return {
    candidateId: candidate.candidateId,
    requisitionId: requisition.id,
    documentId: candidate.documentId,
    revision: requisition.revision,
    text: candidate.text,
    requirements: JSON.parse(requisition.requirements),
    gates: JSON.parse(requisition.gates),
    facts: typeof candidate.facts === 'string' ? JSON.parse(candidate.facts) : candidate.facts,
    rate: candidate.rateAmount == null ? null : {
      amount: candidate.rateAmount,
      currency: candidate.rateCurrency,
      period: candidate.ratePeriod,
    },
  };
}

const MATCH_UPSERT_SQL = `INSERT INTO matches
  (requisitionId, candidateId, documentId, requisitionRevision, engineVersion, score, gateRank, result, createdAt)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  ON CONFLICT(requisitionId, candidateId) DO UPDATE SET
    documentId = excluded.documentId, requisitionRevision = excluded.requisitionRevision,
    engineVersion = excluded.engineVersion, score = excluded.score, gateRank = excluded.gateRank,
    result = excluded.result, createdAt = excluded.createdAt`;

function matchInsertArgs(input, result) {
  return [
    input.requisitionId, input.candidateId, input.documentId, input.revision, ENGINE_VERSION,
    result.score, matchGateRank(result.gateStatus), JSON.stringify(result), now(),
  ];
}

/**
 * Score every candidate against one requisition and store the results.
 * Incremental: rows whose document, JD revision, and engine version are all
 * unchanged are reused, so re-running after an unrelated edit costs nothing.
 * Returns null when the requisition has no requirements (nothing to score
 * against) — callers decide whether that is an error or a skip.
 */
function runRequisitionMatching(db, requisition) {
  const requirements = JSON.parse(requisition.requirements);
  if (!requirements.length) return null;
  const started = performance.now();
  const id = requisition.id;
  const candidates = db.prepare(`SELECT c.id AS candidateId, c.facts, d.id AS documentId, d.text
    , s.rateAmount AS rateAmount, s.rateCurrency AS rateCurrency, s.ratePeriod AS ratePeriod
    FROM candidates c JOIN documents d ON d.candidateId = c.id AND d.rowid = (
      SELECT current.rowid FROM documents current WHERE current.candidateId = c.id
        AND (current.expiresAt IS NULL OR current.expiresAt > datetime('now'))
      ORDER BY current.createdAt DESC, current.rowid DESC LIMIT 1
    ) LEFT JOIN submissions s ON s.candidateId = c.id AND s.requisitionId = ? AND s.isOwner = 1
    WHERE c.archivedAt IS NULL`).all(id);
  const previous = new Map(db.prepare(`SELECT candidateId, documentId, requisitionRevision, engineVersion
    , gateRank, result FROM matches WHERE requisitionId = ?`).all(id).map((row) => [row.candidateId, row]));
  const computed = [];
  const rankUpdates = [];
  let reused = 0;
  for (const candidate of candidates) {
    const cached = previous.get(candidate.candidateId);
    if (cached && cached.documentId === candidate.documentId
      && cached.requisitionRevision === requisition.revision && cached.engineVersion === ENGINE_VERSION) {
      reused += 1;
      const expectedRank = matchGateRank(JSON.parse(cached.result).gateStatus);
      if (cached.gateRank !== expectedRank) rankUpdates.push({ candidateId: candidate.candidateId, gateRank: expectedRank });
      continue;
    }
    const input = buildMatchInput(candidate, requisition);
    computed.push({ input, result: matchResume(input) });
  }
  db.transaction(() => {
    const upsert = db.prepare(MATCH_UPSERT_SQL);
    for (let index = 0; index < computed.length; index += 500) {
      for (const row of computed.slice(index, index + 500)) upsert.run(...matchInsertArgs(row.input, row.result));
    }
    const updateRank = db.prepare('UPDATE matches SET gateRank = ? WHERE requisitionId = ? AND candidateId = ?');
    for (const row of rankUpdates) updateRank.run(row.gateRank, id, row.candidateId);
    audit(db, 'match.run', 'requisition', id, { computed: computed.length, reused, total: candidates.length });
  })();
  return { computed: computed.length, reused, total: candidates.length, ms: Math.round(performance.now() - started) };
}

/**
 * Score one candidate against every non-archived requisition that has
 * requirements — the upload half of realtime matching: a resume entering the
 * pool produces visible match rows for every open JD immediately, without a
 * manual matching run. Cost is one candidate x the open JD count, trivial
 * next to the PDF extraction that preceded it.
 */
function matchCandidateToOpenRequisitions(db, candidateId) {
  const candidate = db.prepare(`SELECT c.id AS candidateId, c.facts, d.id AS documentId, d.text
    FROM candidates c JOIN documents d ON d.candidateId = c.id AND d.rowid = (
      SELECT current.rowid FROM documents current WHERE current.candidateId = c.id
        AND (current.expiresAt IS NULL OR current.expiresAt > datetime('now'))
      ORDER BY current.createdAt DESC, current.rowid DESC LIMIT 1
    ) WHERE c.id = ?`).get(candidateId);
  if (!candidate) return 0;
  const requisitions = db.prepare(`SELECT * FROM requisitions
    WHERE archivedAt IS NULL AND status IN ('draft','open','on_hold')`).all();
  let computed = 0;
  for (const requisition of requisitions) {
    if (!JSON.parse(requisition.requirements).length) continue;
    const owner = db.prepare(`SELECT rateAmount, rateCurrency, ratePeriod FROM submissions
      WHERE candidateId = ? AND requisitionId = ? AND isOwner = 1`).get(candidateId, requisition.id);
    const input = buildMatchInput({
      ...candidate,
      rateAmount: owner?.rateAmount ?? null,
      rateCurrency: owner?.rateCurrency ?? null,
      ratePeriod: owner?.ratePeriod ?? null,
    }, requisition);
    const result = matchResume(input);
    db.prepare(MATCH_UPSERT_SQL).run(...matchInsertArgs(input, result));
    computed += 1;
  }
  if (computed) audit(db, 'match.run', 'candidate', candidateId, { computed, reused: 0, total: computed });
  return computed;
}

function findSubmission(db, { candidateId, requisitionId, vendorId = null }) {
  return db.prepare(`SELECT * FROM submissions
    WHERE candidateId = ? AND requisitionId = ? AND IFNULL(vendorId, '') = IFNULL(?, '')`)
    .get(candidateId, requisitionId, vendorId);
}

function createSubmissionTx(db, { candidateId, requisitionId, vendorId = null, rate = null }) {
  if (findSubmission(db, { candidateId, requisitionId, vendorId })) {
    fail(409, 'already-submitted', 'this candidate has already been submitted to this JD by this vendor');
  }
  const owner = db.prepare('SELECT id, vendorId FROM submissions WHERE candidateId = ? AND requisitionId = ? AND isOwner = 1')
    .get(candidateId, requisitionId);
  const id = newId('sub');
  const timestamp = now();
  db.prepare(`INSERT INTO submissions
    (id, candidateId, requisitionId, vendorId, rateAmount, rateCurrency, ratePeriod, isOwner, submittedAt, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, candidateId, requisitionId, vendorId, rate?.amount ?? null, rate?.currency ?? null, rate?.period ?? null,
      owner ? 0 : 1, timestamp, timestamp);
  return {
    submission: db.prepare('SELECT * FROM submissions WHERE id = ?').get(id),
    ownerConflict: owner ? { submissionId: owner.id, vendorId: owner.vendorId } : undefined,
  };
}

function refreshMatches(db, { candidateId, requisitionId }) {
  const requisitionFilter = requisitionId ? 'AND m.requisitionId = ?' : '';
  const values = requisitionId ? [candidateId, requisitionId] : [candidateId];
  const rows = db.prepare(`SELECT r.*, c.id AS candidateId, c.facts, d.id AS documentId, d.text,
      s.rateAmount, s.rateCurrency, s.ratePeriod
    FROM matches m
    JOIN requisitions r ON r.id = m.requisitionId
    JOIN candidates c ON c.id = m.candidateId
    JOIN documents d ON d.candidateId = c.id AND d.rowid = (
      SELECT current.rowid FROM documents current WHERE current.candidateId = c.id
        AND (current.expiresAt IS NULL OR current.expiresAt > datetime('now'))
      ORDER BY current.createdAt DESC, current.rowid DESC LIMIT 1
    )
    LEFT JOIN submissions s ON s.candidateId = c.id AND s.requisitionId = r.id AND s.isOwner = 1
    WHERE m.candidateId = ? ${requisitionFilter}
    ORDER BY r.id`).all(...values);
  const updates = [];
  for (const row of rows) {
    const input = buildMatchInput(row, row);
    if (input.requirements.length === 0) continue;
    updates.push({ input, result: matchResume(input) });
  }
  if (updates.length) {
    db.transaction(() => {
      const upsert = db.prepare(MATCH_UPSERT_SQL);
      for (const { input, result } of updates) upsert.run(...matchInsertArgs(input, result));
    })();
  }
  return updates.length;
}

function createStructureRoutes(app, config) {
  const { type, collection, table, parentKey, fields, statusField } = config;

  app.get(`/api/hiring/${collection}`, route(`list ${collection}`, (req, res) => {
    const db = getHiringDb();
    const params = listParams(req);
    const filters = [];
    if (parentKey && req.query[parentKey]) filters.push([`${parentKey} = ?`, String(req.query[parentKey])]);
    if (statusField && req.query.status) {
      const parsed = statusSchema.safeParse(req.query.status);
      if (!parsed.success) fail(400, 'invalid', 'invalid status');
      filters.push(['status = ?', parsed.data]);
    }
    if (params.q) filters.push(['name LIKE ?', `%${params.q}%`]);
    const result = pagedList(db, { table, filters, cursor: params.cursor, limit: params.limit, includeArchived: params.includeArchived });
    if (type === 'vendor') {
      result.items = result.items.map((item) => ({
        ...item,
        submissionCount: db.prepare('SELECT count(*) AS count FROM submissions WHERE vendorId = ?').get(item.id).count,
        ownerCount: db.prepare('SELECT count(*) AS count FROM submissions WHERE vendorId = ? AND isOwner = 1').get(item.id).count,
      }));
    }
    res.json({ ok: true, ...result });
  }));

  app.post(`/api/hiring/${collection}`, route(`create ${type}`, (req, res) => {
    const schema = z.object({
      ...(parentKey ? { [parentKey]: z.string().min(1) } : {}),
      name: nameSchema,
      ...(type === 'project' ? { status: statusSchema.optional(), location: z.string().trim().max(200).optional() } : {}),
      ...(type === 'team' ? { leadName: z.string().trim().max(200).optional() } : {}),
      ...(type === 'vendor' ? { contactName: z.string().trim().max(200).optional(), contactEmail: z.string().trim().email().max(320).optional() } : {}),
    });
    const data = body(schema, req);
    const db = getHiringDb();
    if (parentKey) requireParent(db, parentKey === 'clientId' ? 'clients' : 'projects', data[parentKey]);
    const id = newId(type);
    const timestamp = now();
    const columns = ['id', ...Object.keys(data), 'createdAt', 'updatedAt'];
    const values = [id, ...Object.values(data), timestamp, timestamp];
    const insert = db.prepare(`INSERT INTO ${table} (${columns.join(',')}) VALUES (${columns.map(() => '?').join(',')})`);
    db.transaction(() => {
      insert.run(...values);
      auditStructureChange(db, type, id, 'create', Object.keys(data));
    })();
    res.status(201).json({ ok: true, [type]: db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) });
  }));

  app.patch(`/api/hiring/${collection}/:id`, route(`update ${type}`, (req, res) => {
    const id = idParam(req);
    const schema = z.object({
      name: nameSchema.optional(),
      ...(parentKey ? { [parentKey]: z.string().min(1).optional() } : {}),
      ...(type === 'project' ? { status: statusSchema.optional(), location: z.string().trim().max(200).nullable().optional() } : {}),
      ...(type === 'team' ? { leadName: z.string().trim().max(200).nullable().optional() } : {}),
      ...(type === 'vendor' ? {
        contactName: z.string().trim().max(200).nullable().optional(),
        contactEmail: z.string().trim().email().max(320).nullable().optional(),
      } : {}),
      archived: z.boolean().optional(),
    }).refine((data) => Object.keys(data).length > 0, 'at least one field is required');
    const data = body(schema, req);
    const db = getHiringDb();
    const old = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id);
    if (!old) notFound();
    if (parentKey && data[parentKey]) requireParent(db, parentKey === 'clientId' ? 'clients' : 'projects', data[parentKey]);
    if (type === 'team' && data.projectId) requireParent(db, 'projects', data.projectId);
    const fieldsChanged = [];
    const updates = [];
    const values = [];
    for (const [field, value] of Object.entries(data)) {
      if (field === 'archived') continue;
      const next = field === parentKey ? value : value;
      if (old[field] !== next) {
        updates.push(`${field} = ?`);
        values.push(next);
        fieldsChanged.push(field);
      }
    }
    const archiveChanged = data.archived !== undefined && Boolean(old.archivedAt) !== data.archived;
    if (archiveChanged) {
      updates.push('archivedAt = ?');
      values.push(data.archived ? now() : null);
      fieldsChanged.push('archived');
    }
    if (updates.length) {
      updates.push('updatedAt = ?');
      values.push(now(), id);
      db.transaction(() => {
        db.prepare(`UPDATE ${table} SET ${updates.join(', ')} WHERE id = ?`).run(...values);
        const action = archiveChanged ? (data.archived ? 'archive' : 'restore') : 'update';
        auditStructureChange(db, type, id, action, fieldsChanged);
      })();
    }
    res.json({ ok: true, [type]: db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id) });
  }));
}

export function registerHiringRoutes(app) {
  app.get('/api/hiring/status', (_req, res) => {
    const status = hiringStatus();
    res.status(200).json({ ...status, dbPath: status.dbPath ?? hiringDbPath(), schemaVersion: HIRING_SCHEMA_VERSION });
  });

  createStructureRoutes(app, { type: 'client', collection: 'clients', table: 'clients', fields: ['name'] });
  createStructureRoutes(app, { type: 'project', collection: 'projects', table: 'projects', parentKey: 'clientId', fields: ['name', 'status', 'location'], statusField: true });
  createStructureRoutes(app, { type: 'team', collection: 'teams', table: 'teams', parentKey: 'projectId', fields: ['name', 'leadName'] });
  createStructureRoutes(app, { type: 'vendor', collection: 'vendors', table: 'vendors', fields: ['name', 'contactName', 'contactEmail'] });

  app.post('/api/hiring/documents', route('ingest document', async (req, res) => {
    const data = body(z.object({
      fileName: z.string().trim().min(1).max(255),
      base64: z.string().min(1).max(17_000_000)
        .refine((value) => /^[A-Za-z0-9+/]*={0,2}$/.test(value) && value.length % 4 === 0),
      vendorId: z.string().min(1).optional(),
      requisitionId: z.string().min(1).optional(),
      rate: rateSchema.optional(),
      expiresAt: z.string().max(40).optional(),
      expiresInDays: z.number().int().min(1).max(3650).optional(),
    }), req);
    const db = getHiringDb();
    if (data.vendorId) requireParent(db, 'vendors', data.vendorId);
    if (data.requisitionId) requireParent(db, 'requisitions', data.requisitionId);
    const bytes = Buffer.from(data.base64, 'base64');
    const extraction = await extractTextFromFile({ fileName: data.fileName, bytes });
    if (!extraction.ok) return res.status(422).json({ ok: false, code: extraction.code, error: extraction.error });
    const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
    const duplicate = db.prepare('SELECT id, candidateId FROM documents WHERE sha256 = ?').get(sha256);
    if (duplicate) {
      let submission;
      let alreadySubmitted = false;
      if (data.requisitionId) {
        const result = db.transaction(() => {
          const existing = findSubmission(db, {
            candidateId: duplicate.candidateId,
            requisitionId: data.requisitionId,
            vendorId: data.vendorId,
          });
          if (existing) return { submission: existing, alreadySubmitted: true };
          const created = createSubmissionTx(db, {
            candidateId: duplicate.candidateId,
            requisitionId: data.requisitionId,
            vendorId: data.vendorId,
            rate: data.rate,
          });
          audit(db, 'submission.create', 'submission', created.submission.id, { fields: ['candidateId', 'requisitionId', 'vendorId', ...(data.rate ? ['rate'] : [])] });
          return { submission: created.submission, alreadySubmitted: false };
        })();
        submission = result.submission;
        alreadySubmitted = result.alreadySubmitted;
      }
      if (!alreadySubmitted && submission?.isOwner && data.rate) {
        refreshMatches(db, { candidateId: duplicate.candidateId, requisitionId: data.requisitionId });
      }
      return res.json({
        ok: true, status: 'duplicate-file', candidateId: duplicate.candidateId, documentId: duplicate.id,
        ...(submission ? { submission } : {}), ...(alreadySubmitted ? { alreadySubmitted: true } : {}),
        injectionMarkers: extraction.injectionMarkers ?? [],
      });
    }

    const contacts = extractContacts(extraction.text);
    const displayName = guessName(extraction.text, data.fileName);
    const candidateNameKey = nameKey(displayName);
    const matches = db.prepare(`SELECT id, displayName, nameKey, email, phoneKey FROM candidates
      WHERE email = ? OR phoneKey = ? OR nameKey = ?`).all(contacts.email, contacts.phoneKey, candidateNameKey);
    const identity = decideIdentity({ ...contacts, nameKey: candidateNameKey }, matches);
    const candidateId = identity.action === 'attach' ? identity.candidateId : newId('cand');
    const documentId = newId('doc');
    const timestamp = now();
    let expiresAt = null;
    if (data.expiresAt) {
      expiresAt = toSqliteUtc(data.expiresAt);
      if (!expiresAt) fail(400, 'invalid', 'expiresAt must be a valid date');
    } else if (data.expiresInDays) {
      expiresAt = toSqliteUtc(Date.now() + data.expiresInDays * 86_400_000);
    }
    const status = identity.action === 'review' ? 'review' : identity.action === 'attach' ? 'attached' : 'created';
    let submission;
    let alreadySubmitted = false;
    const result = db.transaction(() => {
      // Per-tenant document ceiling: uploads are stored bytes in sqlite, so an
      // unbounded count lets a single account fill the host disk and take down
      // every co-located tenant. The check lives INSIDE the insert transaction
      // — better-sqlite3 transactions are serialized within the process, so a
      // bulk upload racing the last free slot cannot overshoot the cap. It also
      // sits after the duplicate-file branch above: re-submitting an already
      // stored resume adds no document and must never hit the ceiling.
      const documentCount = db.prepare('SELECT COUNT(*) AS c FROM documents').get().c;
      if (documentCount >= 500) {
        const err = new Error('document storage is full (500 documents) — delete old uploads before adding more');
        err.code = 'quota-exceeded';
        throw err;
      }
      if (identity.action !== 'attach') {
        db.prepare(`INSERT INTO candidates (id, displayName, nameKey, email, phoneKey, facts, createdAt, updatedAt)
          VALUES (?, ?, ?, ?, ?, '{}', ?, ?)`)
          .run(candidateId, displayName, candidateNameKey, contacts.email, contacts.phoneKey, timestamp, timestamp);
      }
      db.prepare(`INSERT INTO documents
        (id, candidateId, sha256, fileName, fileType, text, injectionMarkers, reviewReason, reviewCandidateId, createdAt, expiresAt)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(documentId, candidateId, sha256, path.basename(data.fileName), extraction.type, extraction.text,
          JSON.stringify(extraction.injectionMarkers ?? []), identity.action === 'review' ? identity.reason : null,
          identity.action === 'review' ? identity.candidateId : null, timestamp, expiresAt);
      if (data.requisitionId) {
        const existing = findSubmission(db, { candidateId, requisitionId: data.requisitionId, vendorId: data.vendorId });
        if (existing) {
          submission = existing;
          alreadySubmitted = true;
        } else {
          const created = createSubmissionTx(db, {
            candidateId,
            requisitionId: data.requisitionId,
            vendorId: data.vendorId,
            rate: data.rate,
          });
          submission = created.submission;
          audit(db, 'submission.create', 'submission', submission.id, { fields: ['candidateId', 'requisitionId', 'vendorId', ...(data.rate ? ['rate'] : [])] });
        }
      }
      audit(db, 'document.ingest', 'document', documentId, {
        documentId, candidateId, status, fileType: extraction.type,
      });
      return true;
    });
    try {
      result();
    } catch (err) {
      if (err?.code === 'quota-exceeded') {
        return res.status(413).json({ ok: false, code: 'quota-exceeded', error: err.message });
      }
      throw err;
    }
    if (!alreadySubmitted && submission?.isOwner && data.rate) refreshMatches(db, { candidateId, requisitionId: data.requisitionId });
    const matchedRequisitions = matchCandidateToOpenRequisitions(db, candidateId);
    res.status(201).json({
      ok: true, status, candidateId, documentId, expiresAt: fromSqliteUtc(expiresAt), ...(submission ? { submission } : {}),
      ...(alreadySubmitted ? { alreadySubmitted: true } : {}),
      matchedRequisitions,
      injectionMarkers: extraction.injectionMarkers ?? [],
    });
  }));

  app.get('/api/hiring/duplicates', route('list possible duplicates', (req, res) => {
    const db = getHiringDb();
    const rows = db.prepare(`SELECT d.id AS documentId, d.candidateId, d.reviewCandidateId, d.reviewReason,
      source.displayName AS candidateName, source.email AS candidateEmail,
      target.displayName AS possibleMatchName, target.email AS possibleMatchEmail
      FROM documents d JOIN candidates source ON source.id = d.candidateId
      LEFT JOIN candidates target ON target.id = d.reviewCandidateId
      WHERE d.reviewReason IS NOT NULL ORDER BY d.createdAt DESC, d.rowid DESC`).all();
    const firstLines = (candidateId) => {
      const doc = db.prepare(`SELECT text FROM documents WHERE candidateId = ?
        ORDER BY createdAt DESC, rowid DESC LIMIT 1`).get(candidateId);
      return doc ? doc.text.split('\n').slice(0, 3) : [];
    };
    res.json({ ok: true, items: rows.map((row) => ({
      ...row, candidateFirstLines: firstLines(row.candidateId), possibleMatchFirstLines: firstLines(row.reviewCandidateId),
    })) });
  }));

  app.post('/api/hiring/duplicates/:documentId/merge', route('merge possible duplicate', (req, res) => {
    const documentId = req.params.documentId;
    const db = getHiringDb();
    const document = db.prepare('SELECT id, candidateId, reviewCandidateId FROM documents WHERE id = ? AND reviewReason IS NOT NULL').get(documentId);
    if (!document || !document.reviewCandidateId) notFound();
    const from = document.candidateId;
    const into = document.reviewCandidateId;
    if (from === into) fail(400, 'invalid', 'duplicate candidates must be different');
    db.transaction(() => {
      const ownerRows = db.prepare(`SELECT id, requisitionId, vendorId, submittedAt FROM submissions
        WHERE candidateId IN (?, ?) AND isOwner = 1 ORDER BY submittedAt, id`).all(from, into);
      const electedOwner = new Map();
      for (const owner of ownerRows) if (!electedOwner.has(owner.requisitionId)) electedOwner.set(owner.requisitionId, owner);
      db.prepare('UPDATE submissions SET isOwner = 0 WHERE candidateId IN (?, ?)').run(from, into);

      const sourceRows = db.prepare('SELECT * FROM submissions WHERE candidateId = ? ORDER BY submittedAt, id').all(from);
      for (const source of sourceRows) {
        const existing = db.prepare(`SELECT * FROM submissions WHERE candidateId = ? AND requisitionId = ?
          AND IFNULL(vendorId, '') = IFNULL(?, '')`).get(into, source.requisitionId, source.vendorId);
        if (!existing) {
          db.prepare('UPDATE submissions SET candidateId = ? WHERE id = ?').run(into, source.id);
        } else if (source.submittedAt < existing.submittedAt
          || (source.submittedAt === existing.submittedAt && source.id < existing.id)) {
          db.prepare('DELETE FROM submissions WHERE id = ?').run(existing.id);
          db.prepare('UPDATE submissions SET candidateId = ? WHERE id = ?').run(into, source.id);
        } else {
          db.prepare('DELETE FROM submissions WHERE id = ?').run(source.id);
        }
      }

      db.prepare('UPDATE documents SET candidateId = ?, reviewReason = NULL, reviewCandidateId = NULL WHERE candidateId = ?')
        .run(into, from);
      db.prepare('UPDATE documents SET reviewReason = NULL, reviewCandidateId = NULL WHERE id = ?').run(documentId);
      for (const [requisitionId, owner] of electedOwner) {
        const chosen = db.prepare(`SELECT id FROM submissions WHERE candidateId = ? AND requisitionId = ?
          AND IFNULL(vendorId, '') = IFNULL(?, '')`).get(into, requisitionId, owner.vendorId);
        if (chosen) db.prepare('UPDATE submissions SET isOwner = CASE WHEN id = ? THEN 1 ELSE 0 END WHERE candidateId = ? AND requisitionId = ?')
          .run(chosen.id, into, requisitionId);
      }
      db.prepare('DELETE FROM candidates WHERE id = ?').run(from);
      audit(db, 'candidate.merge', 'candidate', into, { from, into });
    })();
    refreshMatches(db, { candidateId: into });
    res.json({ ok: true, candidateId: into });
  }));

  app.post('/api/hiring/duplicates/:documentId/keep', route('keep possible duplicate separate', (req, res) => {
    const db = getHiringDb();
    const document = db.prepare('SELECT id, candidateId FROM documents WHERE id = ? AND reviewReason IS NOT NULL').get(req.params.documentId);
    if (!document) notFound();
    db.transaction(() => {
      db.prepare('UPDATE documents SET reviewReason = NULL, reviewCandidateId = NULL WHERE id = ?').run(document.id);
      audit(db, 'candidate.keep_separate', 'candidate', document.candidateId, { documentId: document.id });
    })();
    res.json({ ok: true });
  }));

  app.post('/api/hiring/submissions', route('create submission', (req, res) => {
    const data = body(z.object({
      candidateId: z.string().min(1),
      requisitionId: z.string().min(1),
      vendorId: z.string().min(1).optional(),
      rate: rateSchema.optional(),
    }), req);
    const db = getHiringDb();
    requireParent(db, 'candidates', data.candidateId);
    requireParent(db, 'requisitions', data.requisitionId);
    if (data.vendorId) requireParent(db, 'vendors', data.vendorId);
    const created = db.transaction(() => {
      const result = createSubmissionTx(db, data);
      audit(db, 'submission.create', 'submission', result.submission.id, {
        fields: ['candidateId', 'requisitionId', 'vendorId', ...(data.rate ? ['rate'] : [])],
      });
      return result;
    })();
    if (created.submission.isOwner && data.rate) {
      refreshMatches(db, { candidateId: data.candidateId, requisitionId: data.requisitionId });
    }
    res.status(201).json({ ok: true, ...created });
  }));

  app.patch('/api/hiring/submissions/:id', route('update submission', (req, res) => {
    const id = idParam(req);
    const data = body(z.object({
      stage: z.enum(['received', 'shortlisted', 'interview', 'offer', 'placed', 'rejected', 'withdrawn']).optional(),
      rate: rateSchema.optional(),
    }).refine((value) => Object.keys(value).length > 0, 'at least one field is required'), req);
    const db = getHiringDb();
    const old = db.prepare('SELECT * FROM submissions WHERE id = ?').get(id);
    if (!old) notFound();
    const updates = [];
    const values = [];
    if (data.stage && data.stage !== old.stage) {
      updates.push('stage = ?');
      values.push(data.stage);
    }
    const rateChanged = data.rate && (
      old.rateAmount !== data.rate.amount || old.rateCurrency !== data.rate.currency || old.ratePeriod !== data.rate.period
    );
    if (rateChanged) {
      updates.push('rateAmount = ?', 'rateCurrency = ?', 'ratePeriod = ?');
      values.push(data.rate.amount, data.rate.currency, data.rate.period);
    }
    if (updates.length) {
      updates.push('updatedAt = ?');
      values.push(now(), id);
      db.transaction(() => {
        db.prepare(`UPDATE submissions SET ${updates.join(', ')} WHERE id = ?`).run(...values);
        if (data.stage && data.stage !== old.stage) {
          audit(db, 'submission.stage', 'submission', id, { from: old.stage, to: data.stage });
        }
        if (rateChanged) audit(db, 'submission.rate', 'submission', id, { fields: ['rate'] });
      })();
    }
    if (rateChanged && old.isOwner) {
      refreshMatches(db, { candidateId: old.candidateId, requisitionId: old.requisitionId });
    }
    res.json({ ok: true, submission: db.prepare('SELECT * FROM submissions WHERE id = ?').get(id) });
  }));

  app.post('/api/hiring/submissions/:id/make-owner', route('change submission owner', (req, res) => {
    const id = idParam(req);
    const { reason } = body(z.object({ reason: z.string().trim().min(1).max(300) }), req);
    const db = getHiringDb();
    const submission = db.prepare('SELECT * FROM submissions WHERE id = ?').get(id);
    if (!submission) notFound();
    const oldOwner = db.prepare(`SELECT id FROM submissions WHERE candidateId = ? AND requisitionId = ? AND isOwner = 1`)
      .get(submission.candidateId, submission.requisitionId);
    db.transaction(() => {
      db.prepare('UPDATE submissions SET isOwner = 0 WHERE candidateId = ? AND requisitionId = ?')
        .run(submission.candidateId, submission.requisitionId);
      db.prepare('UPDATE submissions SET isOwner = 1, ownerReason = ?, updatedAt = ? WHERE id = ?')
        .run(reason, now(), id);
      audit(db, 'submission.owner_override', 'submission', id, {
        fromSubmissionId: oldOwner?.id ?? null,
        reasonLength: reason.length,
      });
    })();
    refreshMatches(db, { candidateId: submission.candidateId, requisitionId: submission.requisitionId });
    res.json({ ok: true, submission: db.prepare('SELECT * FROM submissions WHERE id = ?').get(id) });
  }));

  app.get('/api/hiring/candidates/:id/submissions', route('list candidate submissions', (req, res) => {
    const id = idParam(req);
    const db = getHiringDb();
    requireParent(db, 'candidates', id);
    const items = db.prepare(`SELECT s.*, r.title AS requisitionTitle, r.status AS requisitionStatus,
      p.name AS projectName, v.name AS vendorName
      FROM submissions s JOIN requisitions r ON r.id = s.requisitionId
      JOIN projects p ON p.id = r.projectId LEFT JOIN vendors v ON v.id = s.vendorId
      WHERE s.candidateId = ? ORDER BY s.submittedAt DESC, s.id`).all(id);
    res.json({ ok: true, items });
  }));

  app.get('/api/hiring/candidates/:id/best-jds', route('find best JDs for candidate', (req, res) => {
    const candidateId = idParam(req);
    const db = getHiringDb();
    const candidate = db.prepare('SELECT * FROM candidates WHERE id = ?').get(candidateId);
    if (!candidate) notFound();
    const document = db.prepare(`SELECT id, text FROM documents WHERE candidateId = ?
      AND (expiresAt IS NULL OR expiresAt > datetime('now'))
      ORDER BY createdAt DESC, rowid DESC LIMIT 1`).get(candidateId);
    if (!document) return res.json({ ok: true, items: [] });
    const requisitions = db.prepare(`SELECT r.*, p.name AS projectName, c.name AS clientName
      FROM requisitions r JOIN projects p ON p.id = r.projectId JOIN clients c ON c.id = p.clientId
      WHERE r.status IN ('open','draft') AND r.archivedAt IS NULL ORDER BY r.updatedAt DESC, r.id`).all();
    const cached = new Map(db.prepare('SELECT * FROM matches WHERE candidateId = ?').all(candidateId).map((row) => [row.requisitionId, row]));
    const results = [];
    const pendingWrites = [];
    for (const requisition of requisitions) {
      const requirements = JSON.parse(requisition.requirements);
      if (!requirements.length) continue;
      const owner = db.prepare(`SELECT rateAmount, rateCurrency, ratePeriod
        FROM submissions WHERE candidateId = ? AND requisitionId = ? AND isOwner = 1`).get(candidateId, requisition.id);
      const input = buildMatchInput({
        candidateId,
        documentId: document.id,
        text: document.text,
        facts: candidate.facts,
        rateAmount: owner?.rateAmount ?? null,
        rateCurrency: owner?.rateCurrency ?? null,
        ratePeriod: owner?.ratePeriod ?? null,
      }, requisition);
      const existing = cached.get(requisition.id);
      let result;
      if (existing && existing.documentId === document.id && existing.requisitionRevision === requisition.revision
        && existing.engineVersion === ENGINE_VERSION) {
        result = JSON.parse(existing.result);
        if (existing.gateRank !== matchGateRank(result.gateStatus)) pendingWrites.push({ input, result });
      } else {
        result = matchResume(input);
        pendingWrites.push({ input, result });
      }
      results.push({
        requisitionId: requisition.id,
        title: requisition.title,
        projectName: requisition.projectName,
        clientName: requisition.clientName,
        score: result.score,
        gateStatus: result.gateStatus,
        notFound: result.notFound,
      });
    }
    if (pendingWrites.length) {
      db.transaction(() => {
        const upsert = db.prepare(MATCH_UPSERT_SQL);
        for (const item of pendingWrites) upsert.run(...matchInsertArgs(item.input, item.result));
      })();
    }
    results.sort((a, b) => {
      return matchGateRank(a.gateStatus) - matchGateRank(b.gateStatus)
        || (b.score ?? -1) - (a.score ?? -1) || a.requisitionId.localeCompare(b.requisitionId);
    });
    res.json({ ok: true, items: results.slice(0, 20) });
  }));

  app.get('/api/hiring/candidates', route('list candidates', (req, res) => {
    const db = getHiringDb();
    const limit = Number(req.query.limit ?? 50);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) fail(400, 'invalid', 'limit must be between 1 and 100');
    const filters = ['c.archivedAt IS NULL'];
    const values = [];
    if (req.query.vendorId) {
      const vendorId = String(req.query.vendorId);
      requireParent(db, 'vendors', vendorId);
      filters.push('EXISTS (SELECT 1 FROM submissions sv WHERE sv.candidateId = c.id AND sv.vendorId = ?)');
      values.push(vendorId);
    }
    const q = String(req.query.q ?? '').trim();
    if (q) {
      const tokens = q.split(/\s+/).filter((token) => /[\p{L}\p{N}]/u.test(token));
      const ftsQuery = tokens.map((token) => `"${token.replaceAll('"', '""')}"`).join(' ');
      const matching = ['c.displayName LIKE ?', 'c.email LIKE ?'];
      values.push(`%${q}%`, `%${q}%`);
      if (ftsQuery) {
        matching.push(`EXISTS (SELECT 1 FROM documents_fts JOIN documents fd ON fd.rowid = documents_fts.rowid
          WHERE fd.candidateId = c.id AND (fd.expiresAt IS NULL OR fd.expiresAt > datetime('now'))
          AND documents_fts MATCH ?)`);
        values.push(ftsQuery);
      }
      filters.push(`(${matching.join(' OR ')})`);
    }
    const activeCond = "(ad.expiresAt IS NULL OR ad.expiresAt > datetime('now'))";
    const latestUpload = `(SELECT max(ld.createdAt) FROM documents ld WHERE ld.candidateId = c.id AND (ld.expiresAt IS NULL OR ld.expiresAt > datetime('now')))`;
    const hasActive = `EXISTS (SELECT 1 FROM documents ad WHERE ad.candidateId = c.id AND ${activeCond})`;
    if (req.query.expired === '1') {
      filters.push(`NOT ${hasActive}`);
    } else if (req.query.includeArchived !== '1' && req.query.includeExpired !== '1') {
      filters.push(hasActive);
    }
    for (const [param, op] of [['uploadedAfter', '>='], ['uploadedBefore', '<=']]) {
      if (req.query[param]) {
        const date = String(req.query[param]);
        filters.push(`${latestUpload} ${op} ?`);
        values.push(date.length === 10 ? `${date}T00:00:00.000Z` : date);
      }
    }
    const sort = String(req.query.sort ?? 'name');
    if (!['name', 'newest', 'oldest'].includes(sort)) fail(400, 'invalid', 'sort must be name, newest or oldest');
    const cursor = parseCursor(String(req.query.cursor ?? ''));
    let orderBy = 'ORDER BY c.displayName COLLATE NOCASE, c.id';
    if (sort === 'name') {
      if (cursor) {
        filters.push('(c.displayName COLLATE NOCASE > ? OR (c.displayName COLLATE NOCASE = ? AND c.id > ?))');
        values.push(cursor[0], cursor[0], cursor[1]);
      }
    } else {
      // NULLS LAST in both directions: candidates with no active resume have
      // no upload date, and a missing value must sort deterministically at
      // the end rather than interleaving by sqlite's default null ordering.
      // Cursor continuation then has exactly two cases: after a real
      // timestamp, everything smaller/larger plus the whole null group; after
      // a null, only the remaining null rows (by id).
      const direction = sort === 'newest' ? 'DESC' : 'ASC';
      const cmp = sort === 'newest' ? '<' : '>';
      orderBy = `ORDER BY latestUploadAt ${direction} NULLS LAST, c.id`;
      if (cursor) {
        if (cursor[0] === null) {
          filters.push('(latestUploadAt IS NULL AND c.id > ?)');
          values.push(cursor[1]);
        } else {
          filters.push(`(latestUploadAt ${cmp} ? OR (latestUploadAt = ? AND c.id > ?) OR latestUploadAt IS NULL)`);
          values.push(cursor[0], cursor[0], cursor[1]);
        }
      }
    }
    const sql = `SELECT c.*, ${latestUpload} AS latestUploadAt,
      (SELECT count(*) FROM documents d WHERE d.candidateId = c.id) AS documentCount,
      ${hasActive} AS hasActiveDocuments,
      EXISTS (SELECT 1 FROM documents di WHERE di.candidateId = c.id AND di.injectionMarkers != '[]') AS hasInjectionMarkers,
      EXISTS (SELECT 1 FROM documents dd WHERE dd.candidateId = c.id AND dd.reviewReason IS NOT NULL) AS pendingDuplicate
      FROM candidates c WHERE ${filters.join(' AND ')}
      ${orderBy} LIMIT ?`;
    const rows = db.prepare(sql).all(...values, limit + 1);
    const hasMore = rows.length > limit;
    const items = rows.slice(0, limit).map((row) => ({
      ...row,
      facts: JSON.parse(row.facts),
      hasInjectionMarkers: Boolean(row.hasInjectionMarkers),
      pendingDuplicate: Boolean(row.pendingDuplicate),
      hasActiveDocuments: Boolean(row.hasActiveDocuments),
    }));
    const last = items.at(-1);
    const cursorValue = sort === 'name'
      ? (last ? [last.displayName, last.id] : null)
      : (last ? [last.latestUploadAt, last.id] : null);
    res.json({
      ok: true, items,
      nextCursor: hasMore && cursorValue ? Buffer.from(JSON.stringify(cursorValue)).toString('base64url') : null,
    });
  }));

  app.patch('/api/hiring/documents/:id', route('update document expiry', (req, res) => {
    const id = idParam(req);
    const data = body(z.object({
      expiresAt: z.string().max(40).nullable().optional(),
      extendDays: z.number().int().min(1).max(3650).optional(),
    }), req);
    const db = getHiringDb();
    const doc = db.prepare('SELECT id, candidateId, expiresAt FROM documents WHERE id = ?').get(id);
    if (!doc) notFound();
    let next;
    if (data.extendDays) {
      const base = doc.expiresAt && doc.expiresAt > toSqliteUtc(Date.now())
        ? new Date(`${doc.expiresAt.replace(' ', 'T')}Z`).getTime()
        : Date.now();
      next = toSqliteUtc(base + data.extendDays * 86_400_000);
    } else if (data.expiresAt === null) {
      next = null;
    } else if (data.expiresAt) {
      next = toSqliteUtc(data.expiresAt);
      if (!next) fail(400, 'invalid', 'expiresAt must be a valid date');
    } else {
      fail(400, 'invalid', 'provide expiresAt or extendDays');
    }
    db.transaction(() => {
      db.prepare('UPDATE documents SET expiresAt = ? WHERE id = ?').run(next, id);
      audit(db, 'document.expiry', 'document', id, { fields: ['expiresAt'] });
    })();
    refreshMatches(db, { candidateId: doc.candidateId });
    res.json({ ok: true, document: { id, expiresAt: fromSqliteUtc(next) } });
  }));

  app.get('/api/hiring/candidates/:id', route('get candidate', (req, res) => {
    const id = idParam(req);
    const db = getHiringDb();
    const row = db.prepare('SELECT * FROM candidates WHERE id = ?').get(id);
    if (!row) notFound();
    const documents = db.prepare(`SELECT id, fileName, fileType, text, injectionMarkers, reviewReason, reviewCandidateId, createdAt, expiresAt
      FROM documents WHERE candidateId = ? ORDER BY createdAt DESC, rowid DESC`).all(id)
      .map((doc) => ({ ...doc, injectionMarkers: JSON.parse(doc.injectionMarkers), expiresAt: doc.expiresAt ? `${doc.expiresAt.replace(' ', 'T')}Z` : null }));
    const submissions = db.prepare(`SELECT s.*, r.title AS requisitionTitle, p.name AS projectName, v.name AS vendorName
      FROM submissions s JOIN requisitions r ON r.id = s.requisitionId
      JOIN projects p ON p.id = r.projectId LEFT JOIN vendors v ON v.id = s.vendorId
      WHERE s.candidateId = ? ORDER BY s.submittedAt DESC, s.id`).all(id);
    res.json({ ok: true, candidate: { ...row, facts: JSON.parse(row.facts), documents, submissions } });
  }));

  app.patch('/api/hiring/candidates/:id', route('update candidate', (req, res) => {
    const id = idParam(req);
    const factsSchema = z.object({
      location: z.string().trim().max(200).nullable().optional(),
      workAuthorization: z.string().trim().max(200).nullable().optional(),
      availableFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    });
    const data = body(z.object({
      displayName: nameSchema.optional(),
      email: z.string().trim().email().max(320).nullable().optional(),
      facts: factsSchema.optional(),
      archived: z.boolean().optional(),
    }).refine((value) => Object.keys(value).length > 0, 'at least one field is required'), req);
    const db = getHiringDb();
    const existing = db.prepare('SELECT * FROM candidates WHERE id = ?').get(id);
    if (!existing) notFound();
    const fields = [];
    const updates = [];
    const values = [];
    if (data.displayName && data.displayName !== existing.displayName) {
      updates.push('displayName = ?', 'nameKey = ?');
      values.push(data.displayName, nameKey(data.displayName));
      fields.push('displayName');
    }
    if (data.email !== undefined && data.email !== existing.email) {
      updates.push('email = ?');
      values.push(data.email);
      fields.push('email');
    }
    if (data.facts) {
      const facts = { ...JSON.parse(existing.facts), ...data.facts };
      if (JSON.stringify(facts) !== existing.facts) {
        updates.push('facts = ?');
        values.push(JSON.stringify(facts));
        fields.push('facts');
      }
    }
    const archiveChanged = data.archived !== undefined && Boolean(existing.archivedAt) !== data.archived;
    if (archiveChanged) {
      updates.push('archivedAt = ?');
      values.push(data.archived ? now() : null);
      fields.push('archived');
    }
    if (updates.length) {
      updates.push('updatedAt = ?');
      values.push(now(), id);
      db.transaction(() => {
        db.prepare(`UPDATE candidates SET ${updates.join(', ')} WHERE id = ?`).run(...values);
        audit(db, 'candidate.update', 'candidate', id, { fields });
      })();
    }
    if (fields.includes('facts')) refreshMatches(db, { candidateId: id });
    const candidate = db.prepare('SELECT * FROM candidates WHERE id = ?').get(id);
    res.json({ ok: true, candidate: { ...candidate, facts: JSON.parse(candidate.facts) } });
  }));

  app.delete('/api/hiring/candidates/:id', route('purge candidate', (req, res) => {
    const id = idParam(req);
    if (req.body?.confirm !== 'PURGE') fail(409, 'confirmation-required', 'confirmation required — send { confirm: "PURGE" } to proceed');
    const db = getHiringDb();
    if (!db.prepare('SELECT id FROM candidates WHERE id = ?').get(id)) notFound();
    const documents = db.prepare('SELECT count(*) AS count FROM documents WHERE candidateId = ?').get(id).count;
    const submissions = db.prepare('SELECT count(*) AS count FROM submissions WHERE candidateId = ?').get(id).count;
    db.transaction(() => {
      db.prepare('DELETE FROM candidates WHERE id = ?').run(id);
      audit(db, 'candidate.purge', 'candidate', id, { documents, submissions });
    })();
    res.json({ ok: true, documentsPurged: documents, submissionsPurged: submissions });
  }));

  app.post('/api/hiring/purge-all', route('purge all Hiring data', (req, res) => {
    if (req.body?.confirm !== 'PURGE') fail(409, 'confirmation-required', 'confirmation required — send { confirm: "PURGE" } to proceed');
    const dbPath = hiringDbPath();
    closeHiringDb();
    for (const suffix of ['', '-wal', '-shm']) fs.rmSync(`${dbPath}${suffix}`, { force: true });
    fs.mkdirSync(dataDir(), { recursive: true });
    getHiringDb();
    res.json({ ok: true });
  }));

  app.get('/api/hiring/requisitions/:id/shortlist.csv', route('export shortlist', (req, res) => {
    const requisitionId = idParam(req);
    const db = getHiringDb();
    const requisition = db.prepare('SELECT * FROM requisitions WHERE id = ?').get(requisitionId);
    if (!requisition) notFound();
    const hideNames = req.query.hideNames === '1';
    const rows = db.transaction(() => {
      const matches = db.prepare(`SELECT s.id AS submissionId, s.stage, c.id AS candidateId, c.displayName, v.name AS vendorName,
        s.rateAmount, s.rateCurrency, s.ratePeriod, c.facts,
        d.id AS currentDocumentId, d.text AS currentText,
        m.documentId AS matchedDocumentId, m.requisitionRevision AS matchedRevision,
        m.engineVersion AS matchedEngineVersion, m.score AS matchScore, m.result AS matchResult
        FROM submissions s JOIN candidates c ON c.id = s.candidateId
        JOIN documents d ON d.candidateId = c.id AND d.rowid = (
          SELECT current.rowid FROM documents current WHERE current.candidateId = c.id
        AND (current.expiresAt IS NULL OR current.expiresAt > datetime('now'))
          ORDER BY current.createdAt DESC, current.rowid DESC LIMIT 1
        )
        LEFT JOIN matches m ON m.candidateId = s.candidateId AND m.requisitionId = s.requisitionId
        LEFT JOIN vendors v ON v.id = s.vendorId
        WHERE s.requisitionId = ? AND s.isOwner = 1 AND c.archivedAt IS NULL
          AND s.stage IN ('shortlisted','interview','offer','placed')
        `).all(requisitionId);
      const upsert = db.prepare(MATCH_UPSERT_SQL);
      const hasRequirements = JSON.parse(requisition.requirements).length > 0;
      const refreshed = matches.map((row) => {
        let result;
        let score = row.matchScore;
        const stale = !row.matchResult || row.matchedRevision !== requisition.revision
          || row.matchedEngineVersion !== ENGINE_VERSION || row.matchedDocumentId !== row.currentDocumentId
          || (!hasRequirements && row.matchScore !== null);
        if (stale) {
          const input = buildMatchInput({
            candidateId: row.candidateId,
            documentId: row.currentDocumentId,
            text: row.currentText,
            facts: row.facts,
            rateAmount: row.rateAmount,
            rateCurrency: row.rateCurrency,
            ratePeriod: row.ratePeriod,
          }, requisition);
          result = matchResume(input);
          score = result.score;
          if (hasRequirements) upsert.run(...matchInsertArgs(input, result));
        } else {
          result = JSON.parse(row.matchResult);
        }
        return { ...row, score, result };
      }).sort((a, b) => matchGateRank(a.result.gateStatus) - matchGateRank(b.result.gateStatus)
        || (b.score ?? -1) - (a.score ?? -1) || a.candidateId.localeCompare(b.candidateId));
      const output = refreshed.map((row, index) => {
        const result = row.result;
        const evidence = result.items.flatMap((item) => item.evidence.map((quote) =>
          `Line ${quote.line}: "${hideNames ? redactCandidateName(quote.quote, row.displayName) : quote.quote}"`)).join('\n');
        return [
          index + 1,
          hideNames ? candidateLabel(row.candidateId) : row.displayName,
          row.score,
          result.gateStatus,
          result.items.filter((item) => item.found).map((item) => item.skill).join('; '),
          evidence,
          result.notFound.join('; '),
          row.vendorName,
          row.stage,
        ];
      });
      audit(db, 'export.shortlist', 'requisition', requisitionId, { hideNames, rows: output.length });
      return output;
    })();
    const csv = csvDocument(
      ['rank', 'candidate', 'score', 'gate_status', 'matched_requirements', 'evidence', 'not_found', 'vendor', 'stage'],
      rows,
    );
    res.type('text/csv').set('Content-Disposition', `attachment; filename="shortlist-${requisitionId}.csv"`).send(csv);
  }));

  app.get('/api/hiring/audit', route('list audit log', (req, res) => {
    const db = getHiringDb();
    const limit = Number(req.query.limit ?? 50);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) fail(400, 'invalid', 'limit must be between 1 and 100');
    const filters = [];
    const values = [];
    if (req.query.entityType) { filters.push('entityType = ?'); values.push(String(req.query.entityType)); }
    if (req.query.cursor) {
      let cursor;
      try {
        cursor = Number(Buffer.from(String(req.query.cursor), 'base64url').toString('utf8'));
        if (!Number.isSafeInteger(cursor) || cursor < 1) throw new Error();
      } catch { fail(400, 'invalid', 'invalid cursor'); }
      filters.push('seq < ?');
      values.push(cursor);
    }
    const rows = db.prepare(`SELECT * FROM audit_log ${filters.length ? `WHERE ${filters.join(' AND ')}` : ''}
      ORDER BY seq DESC LIMIT ?`).all(...values, limit + 1);
    const hasMore = rows.length > limit;
    const items = rows.slice(0, limit).map((row) => ({ ...row, detail: JSON.parse(row.detail) }));
    const last = items.at(-1);
    res.json({
      ok: true, items,
      nextCursor: hasMore && last ? Buffer.from(String(last.seq)).toString('base64url') : null,
    });
  }));

  app.get('/api/hiring/audit.csv', route('export audit log', (req, res) => {
    const db = getHiringDb();
    const rows = db.prepare(`SELECT seq, at, action, entityType, entityId, detail FROM audit_log
      ${req.query.entityType ? 'WHERE entityType = ?' : ''} ORDER BY seq DESC`)
      .all(...(req.query.entityType ? [String(req.query.entityType)] : []))
      .map((row) => [row.seq, row.at, row.action, row.entityType, row.entityId, row.detail]);
    const csv = csvDocument(['seq', 'at', 'action', 'entityType', 'entityId', 'detail'], rows);
    res.type('text/csv').set('Content-Disposition', 'attachment; filename="hiring-audit.csv"').send(csv);
  }));

  app.get('/api/hiring/overview', route('get Hiring overview', (_req, res) => {
    const db = getHiringDb();
    const count = (sql) => db.prepare(sql).get().count;
    const submissionsByStage = Object.fromEntries(db.prepare('SELECT stage, count(*) AS count FROM submissions GROUP BY stage')
      .all().map((row) => [row.stage, row.count]));
    const overview = {
      clients: count('SELECT count(*) AS count FROM clients WHERE archivedAt IS NULL'),
      activeProjects: count("SELECT count(*) AS count FROM projects WHERE archivedAt IS NULL AND status = 'active'"),
      openRequisitions: count("SELECT count(*) AS count FROM requisitions WHERE archivedAt IS NULL AND status = 'open'"),
      openings: db.prepare("SELECT COALESCE(sum(openings), 0) AS count FROM requisitions WHERE archivedAt IS NULL AND status = 'open'").get().count,
      candidates: count('SELECT count(*) AS count FROM candidates WHERE archivedAt IS NULL'),
      submissionsByStage,
      pendingDuplicates: count('SELECT count(*) AS count FROM documents WHERE reviewReason IS NOT NULL'),
      requisitionsNeedingMatch: count(`SELECT count(*) AS count FROM requisitions r
        WHERE r.archivedAt IS NULL AND r.requirements != '[]' AND EXISTS (
          SELECT 1 FROM candidates c JOIN documents d ON d.candidateId = c.id AND d.rowid = (
            SELECT current.rowid FROM documents current WHERE current.candidateId = c.id
        AND (current.expiresAt IS NULL OR current.expiresAt > datetime('now'))
            ORDER BY current.createdAt DESC, current.rowid DESC LIMIT 1
          ) LEFT JOIN matches m ON m.requisitionId = r.id AND m.candidateId = c.id
          WHERE c.archivedAt IS NULL AND (m.candidateId IS NULL OR m.requisitionRevision != r.revision
            OR m.engineVersion != '${ENGINE_VERSION}' OR m.documentId != d.id)
        )`),
    };
    res.json({ ok: true, ...overview });
  }));

  app.get('/api/hiring/requisitions', route('list requisitions', (req, res) => {
    const db = getHiringDb();
    const filters = ['r.archivedAt IS NULL'];
    const values = [];
    for (const field of ['projectId', 'teamId', 'status']) {
      if (req.query[field]) {
        filters.push(`r.${field} = ?`);
        values.push(String(req.query[field]));
      }
    }
    if (req.query.q) {
      filters.push('(r.title LIKE ? OR r.jdText LIKE ?)');
      values.push(`%${String(req.query.q)}%`, `%${String(req.query.q)}%`);
    }
    const rows = db.prepare(`SELECT r.*, p.name AS projectName, c.name AS clientName, t.name AS teamName,
      (SELECT count(*) FROM submissions s WHERE s.requisitionId = r.id) AS submissionCount,
      NOT EXISTS (
        SELECT 1 FROM candidates ca
        JOIN documents d ON d.candidateId = ca.id AND d.rowid = (
          SELECT d2.rowid FROM documents d2 WHERE d2.candidateId = ca.id AND (d2.expiresAt IS NULL OR d2.expiresAt > datetime('now')) ORDER BY d2.createdAt DESC, d2.rowid DESC LIMIT 1
        )
        LEFT JOIN matches m ON m.requisitionId = r.id AND m.candidateId = ca.id
        WHERE ca.archivedAt IS NULL AND (m.candidateId IS NULL OR m.requisitionRevision != r.revision OR m.documentId != d.id)
      ) AS matchesFresh
      FROM requisitions r JOIN projects p ON p.id = r.projectId JOIN clients c ON c.id = p.clientId
      LEFT JOIN teams t ON t.id = r.teamId WHERE ${filters.join(' AND ')}
      ORDER BY r.updatedAt DESC, r.id`).all(...values).map((row) => ({ ...row, matchesFresh: Boolean(row.matchesFresh) }));
    res.json({ ok: true, items: rows });
  }));

  app.get('/api/hiring/requisitions/:id', route('get requisition', (req, res) => {
    const db = getHiringDb();
    const row = db.prepare(`SELECT r.*, p.name AS projectName, c.name AS clientName, t.name AS teamName
      FROM requisitions r JOIN projects p ON p.id = r.projectId JOIN clients c ON c.id = p.clientId
      LEFT JOIN teams t ON t.id = r.teamId WHERE r.id = ?`).get(idParam(req));
    if (!row) notFound();
    res.json({ ok: true, requisition: { ...row, requirements: JSON.parse(row.requirements), gates: JSON.parse(row.gates) } });
  }));

  app.post('/api/hiring/requisitions/:id/match', route('run requisition matching', (req, res) => {
    const id = idParam(req);
    const db = getHiringDb();
    const requisition = db.prepare('SELECT * FROM requisitions WHERE id = ?').get(id);
    if (!requisition) notFound();
    const outcome = runRequisitionMatching(db, requisition);
    if (!outcome) fail(400, 'no-requirements', 'add at least one requirement before matching');
    res.json({ ok: true, ...outcome });
  }));

  app.get('/api/hiring/requisitions/:id/matches', route('list requisition matches', (req, res) => {
    const id = idParam(req);
    const db = getHiringDb();
    const requisition = db.prepare('SELECT id, revision FROM requisitions WHERE id = ?').get(id);
    if (!requisition) notFound();
    const limit = Number(req.query.limit ?? 50);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) fail(400, 'invalid', 'limit must be between 1 and 100');
    const gate = String(req.query.gate ?? 'all');
    if (!['all', 'pass', 'unknown', 'fail'].includes(gate)) fail(400, 'invalid', 'invalid gate filter');
    const minScore = req.query.minScore === undefined ? null : Number(req.query.minScore);
    if (minScore !== null && (!Number.isFinite(minScore) || minScore < 0 || minScore > 100)) fail(400, 'invalid', 'minScore must be between 0 and 100');
    const submittedOnly = req.query.submittedOnly === '1';
    const hideNames = req.query.hideNames === '1';
    const filters = ['m.requisitionId = ?', 'c.archivedAt IS NULL'];
    const values = [id];
    if (gate !== 'all') {
      filters.push(`json_extract(m.result, '$.gateStatus') = ?`);
      values.push(gate);
    }
    if (minScore !== null) { filters.push('m.score >= ?'); values.push(minScore); }
    if (submittedOnly) filters.push('s.id IS NOT NULL');
    if (req.query.vendorId) { filters.push('s.vendorId = ?'); values.push(String(req.query.vendorId)); }
    if (req.query.stage) { filters.push('s.stage = ?'); values.push(String(req.query.stage)); }
    const countFilters = [...filters];
    const countValues = [...values];
    if (req.query.cursor) {
      let cursor;
      try {
        cursor = JSON.parse(Buffer.from(String(req.query.cursor), 'base64url').toString('utf8'));
        if (!Array.isArray(cursor) || cursor.length !== 3
          || !Number.isInteger(cursor[0]) || typeof cursor[1] !== 'number' || typeof cursor[2] !== 'string') throw new Error();
      } catch { fail(400, 'invalid', 'invalid cursor'); }
      filters.push('(m.gateRank > ? OR (m.gateRank = ? AND (m.score < ? OR (m.score = ? AND m.candidateId > ?))))');
      values.push(cursor[0], cursor[0], cursor[1], cursor[1], cursor[2]);
    }
    const allCandidates = db.prepare(`SELECT count(*) AS count FROM candidates c
      JOIN documents d ON d.candidateId = c.id AND d.rowid = (
        SELECT current.rowid FROM documents current WHERE current.candidateId = c.id
        AND (current.expiresAt IS NULL OR current.expiresAt > datetime('now'))
        ORDER BY current.createdAt DESC, current.rowid DESC LIMIT 1
      ) WHERE c.archivedAt IS NULL`).get().count;
    const freshMatches = db.prepare(`SELECT count(*) AS count FROM matches m JOIN candidates c ON c.id = m.candidateId
      JOIN documents d ON d.candidateId = c.id AND d.rowid = (
        SELECT current.rowid FROM documents current WHERE current.candidateId = c.id
        AND (current.expiresAt IS NULL OR current.expiresAt > datetime('now'))
        ORDER BY current.createdAt DESC, current.rowid DESC LIMIT 1
      ) WHERE m.requisitionId = ? AND c.archivedAt IS NULL AND m.requisitionRevision = ?
      AND m.engineVersion = ? AND m.documentId = d.id`).get(id, requisition.revision, ENGINE_VERSION).count;
    const countQuery = `SELECT count(*) AS count FROM matches m
      JOIN candidates c ON c.id = m.candidateId
      LEFT JOIN submissions s ON s.candidateId = m.candidateId AND s.requisitionId = m.requisitionId AND s.isOwner = 1
      WHERE ${countFilters.join(' AND ')}`;
    const total = db.prepare(countQuery).get(...countValues).count;
    const rows = db.prepare(`SELECT m.*, c.displayName, c.email, d.id AS currentDocumentId, s.id AS submissionId,
      s.stage, s.isOwner, v.name AS vendorName
      FROM matches m JOIN candidates c ON c.id = m.candidateId AND c.archivedAt IS NULL
      JOIN documents d ON d.candidateId = c.id AND d.rowid = (
        SELECT current.rowid FROM documents current WHERE current.candidateId = c.id
        AND (current.expiresAt IS NULL OR current.expiresAt > datetime('now'))
        ORDER BY current.createdAt DESC, current.rowid DESC LIMIT 1
      )
      LEFT JOIN submissions s ON s.candidateId = m.candidateId AND s.requisitionId = m.requisitionId AND s.isOwner = 1
      LEFT JOIN vendors v ON v.id = s.vendorId
      WHERE ${filters.join(' AND ')}
      ORDER BY m.gateRank ASC, m.score DESC, m.candidateId ASC LIMIT ?`).all(...values, limit + 1);
    const hasMore = rows.length > limit;
    const selected = rows.slice(0, limit);
    const items = selected.map((row) => {
      const result = JSON.parse(row.result);
      const stale = row.requisitionRevision !== requisition.revision || row.engineVersion !== ENGINE_VERSION || row.documentId !== row.currentDocumentId;
      return {
        candidateId: row.candidateId,
        displayName: hideNames ? candidateLabel(row.candidateId) : row.displayName,
        email: hideNames ? null : row.email,
        score: row.score,
        gateStatus: result.gateStatus,
        gates: result.gates,
        items: hideNames ? result.items.map((item) => ({
          ...item,
          evidence: item.evidence.map((evidence) => ({
            ...evidence,
            quote: redactCandidateName(evidence.quote, row.displayName),
          })),
        })) : result.items,
        notFound: result.notFound,
        documentId: row.documentId,
        stale,
        ...(row.submissionId ? { submission: { id: row.submissionId, vendorName: row.vendorName, stage: row.stage, isOwner: Boolean(row.isOwner) } } : {}),
      };
    });
    const last = selected.at(-1);
    const nextCursor = hasMore && last
      ? Buffer.from(JSON.stringify([last.gateRank, last.score, last.candidateId])).toString('base64url')
      : null;
    res.json({ ok: true, fresh: freshMatches === allCandidates, total, items, nextCursor });
  }));

  // Aggregated KPI analytics for one requisition — the recruiter cockpit.
  // Pure aggregation of recorded matcher/pipeline data; the narrative is
  // validated against these exact numbers before display.
  app.get('/api/hiring/requisitions/:id/analytics', route('requisition analytics', (req, res) => {
    const id = idParam(req);
    const db = getHiringDb();
    const analytics = buildRequisitionAnalytics(db, id);
    if (!analytics) notFound();
    res.json({ ok: true, analytics });
  }));

  app.post('/api/hiring/requisitions/:id/analytics/narrative', route('explain pool analytics', async (req, res) => {
    const id = idParam(req);
    const db = getHiringDb();
    const analytics = buildRequisitionAnalytics(db, id);
    if (!analytics) notFound();
    const narrative = await explainPool(analytics);
    audit(db, 'analytics.narrative', 'requisition', id, { source: narrative.source });
    res.json({ ok: true, narrative });
  }));

  // Evidence-bound plain-language explanation of one match. The LLM may write
  // the prose, but every quote must verify verbatim against the resume text and
  // every number must come from the matcher inputs — violations degrade to the
  // deterministic rules explanation (server/hiring/explain.mjs).
  app.post('/api/hiring/requisitions/:id/explain/:candidateId', route('explain match', async (req, res) => {
    const id = idParam(req);
    const candidateId = String(req.params.candidateId ?? '');
    const db = getHiringDb();
    const requisition = db.prepare('SELECT id, title, revision FROM requisitions WHERE id = ?').get(id);
    if (!requisition) notFound();
    const row = db.prepare('SELECT m.score, m.result FROM matches m WHERE m.requisitionId = ? AND m.candidateId = ?').get(id, candidateId);
    if (!row) fail(404, 'not-found', 'no match row — run matching first');
    const result = JSON.parse(row.result);
    const doc = db.prepare(`SELECT text FROM documents WHERE candidateId = ?
      ORDER BY createdAt DESC, rowid DESC LIMIT 1`).get(candidateId);
    let explanation = await explainMatch({
      score: row.score,
      items: result.items ?? [],
      notFound: result.notFound ?? [],
      gates: result.gates ?? [],
      gateStatus: result.gateStatus,
      resumeText: doc?.text ?? '',
      jdTitle: requisition.title,
    });
    if (req.query.hideNames === '1') {
      const candidate = db.prepare('SELECT displayName FROM candidates WHERE id = ?').get(candidateId);
      explanation = redactExplanation(explanation, { displayName: candidate?.displayName });
    }
    audit(db, 'match.explain', 'requisition', id, { candidateId, source: explanation.source });
    res.json({ ok: true, explanation });
  }));

  app.post('/api/hiring/requisitions', route('create requisition', async (req, res) => {
    const data = body(z.object({
      projectId: z.string().min(1),
      teamId: z.string().min(1).optional(),
      title: nameSchema,
      jdText: z.string().min(1).max(100000),
      openings: z.number().int().positive().optional(),
    }), req);
    const db = getHiringDb();
    requireParent(db, 'projects', data.projectId);
    if (data.teamId && !db.prepare('SELECT id FROM teams WHERE id = ? AND projectId = ?').get(data.teamId, data.projectId)) {
      fail(400, 'invalid', 'team must belong to the selected project');
    }
    const suggested = await extractJobDetailsFromJd({ jdText: data.jdText });
    const requirements = [
      ...suggested.mustHaveSkills.map((skill) => ({ skill, level: 'must' })),
      ...suggested.niceToHaveSkills.map((skill) => ({ skill, level: 'nice' })),
    ];
    const id = newId('req');
    const timestamp = now();
    db.transaction(() => {
      db.prepare(`INSERT INTO requisitions
        (id, projectId, teamId, title, jdText, openings, status, requirements, gates, revision, createdAt, updatedAt)
        VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, '{}', 1, ?, ?)`)
        .run(id, data.projectId, data.teamId ?? null, data.title, data.jdText, data.openings ?? 1, JSON.stringify(requirements), timestamp, timestamp);
      audit(db, 'requisition.create', 'requisition', id, { fields: Object.keys(data) });
    })();
    // realtime matching: a newly created JD scores the whole pool immediately,
    // so the matches table and cockpit have results the moment the recruiter
    // navigates to them — no manual 'run matching' step. skipped quietly when
    // requirement extraction found nothing to score against.
    const created = db.prepare('SELECT * FROM requisitions WHERE id = ?').get(id);
    const matching = runRequisitionMatching(db, created);
    res.status(201).json({
      ok: true,
      requisition: { ...created, requirements, gates: {} },
      suggested: true,
      ...(matching ? { matching } : {}),
    });
  }));

  app.patch('/api/hiring/requisitions/:id', route('update requisition', (req, res) => {
    const id = idParam(req);
    const schema = z.object({
      title: nameSchema.optional(),
      jdText: z.string().min(1).max(100000).optional(),
      openings: z.number().int().positive().optional(),
      status: jdStatusSchema.optional(),
      requirements: z.array(requirementSchema).max(40).optional(),
      gates: gatesSchema.optional(),
      teamId: z.string().min(1).nullable().optional(),
    }).refine((data) => Object.keys(data).length > 0, 'at least one field is required');
    const data = body(schema, req);
    if (data.requirements) {
      const seen = new Set();
      for (const requirement of data.requirements) {
        const key = requirement.skill.toLocaleLowerCase();
        if (seen.has(key)) fail(400, 'invalid', `duplicate requirement skill: ${requirement.skill}`);
        seen.add(key);
      }
    }
    const db = getHiringDb();
    const old = db.prepare('SELECT * FROM requisitions WHERE id = ?').get(id);
    if (!old) notFound();
    if ('teamId' in data && data.teamId !== null
      && !db.prepare('SELECT id FROM teams WHERE id = ? AND projectId = ?').get(data.teamId, old.projectId)) {
      fail(400, 'invalid', 'team must belong to the requisition project');
    }
    const changed = [];
    const updates = [];
    const values = [];
    let bumpsRevision = false;
    for (const [field, value] of Object.entries(data)) {
      const stored = field === 'requirements' || field === 'gates' ? JSON.stringify(value) : value;
      const previous = old[field];
      if (previous !== stored) {
        updates.push(`${field} = ?`);
        values.push(stored);
        changed.push(field);
        if (['jdText', 'requirements', 'gates'].includes(field)) bumpsRevision = true;
      }
    }
    if (updates.length) {
      updates.push('updatedAt = ?');
      values.push(now());
      if (bumpsRevision) updates.push('revision = revision + 1');
      if (data.status === 'open' && old.status !== 'open') {
        updates.push('reviewedAt = ?');
        values.push(now());
      }
      values.push(id);
      db.transaction(() => {
        db.prepare(`UPDATE requisitions SET ${updates.join(', ')} WHERE id = ?`).run(...values);
        if (changed.includes('status')) audit(db, 'requisition.status', 'requisition', id, { from: old.status, to: data.status });
        audit(db, 'requisition.update', 'requisition', id, { fields: changed });
      })();
    }
    const row = db.prepare('SELECT * FROM requisitions WHERE id = ?').get(id);
    // a revision bump invalidates every cached score — recompute now so the
    // matches table, cockpit, and staleness warnings never show a stale pool
    // as if it were current. when the edit removes the last requirement the
    // scores become meaningless entirely: delete them rather than leave
    // fabricated-looking rows behind
    let matching = null;
    if (bumpsRevision) {
      if (JSON.parse(row.requirements).length) {
        matching = runRequisitionMatching(db, row);
      } else {
        db.transaction(() => {
          db.prepare('DELETE FROM matches WHERE requisitionId = ?').run(id);
          audit(db, 'match.clear', 'requisition', id, { reason: 'requirements-removed' });
        })();
      }
    }
    res.json({
      ok: true,
      requisition: { ...row, requirements: JSON.parse(row.requirements), gates: JSON.parse(row.gates) },
      ...(matching ? { matching } : {}),
    });
  }));
}
