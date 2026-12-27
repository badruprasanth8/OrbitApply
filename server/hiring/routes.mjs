import crypto from 'node:crypto';
import path from 'node:path';
import { z } from 'zod';
import { extractJobDetailsFromJd } from '../ai/jdCurator.mjs';
import { HIRING_SCHEMA_VERSION } from './schema.mjs';
import { audit, getHiringDb, hiringDbPath, hiringStatus, HiringUnavailableError, newId, now } from './store.mjs';
import { decideIdentity, extractContacts, guessName, nameKey } from './identity.mjs';
import { extractTextFromFile } from '../services/resumeFileExtractor.mjs';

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
    if (!Array.isArray(value) || value.length !== 2 || value.some((item) => typeof item !== 'string')) throw new Error();
    return value;
  } catch {
    fail(400, 'invalid', 'invalid cursor');
  }
}

function encodeCursor(row) {
  return Buffer.from(JSON.stringify([row.name, row.id])).toString('base64url');
}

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

function createSubmissionTx(db, { candidateId, requisitionId, vendorId = null, rate = null }) {
  const exists = db.prepare(`SELECT id FROM submissions
    WHERE candidateId = ? AND requisitionId = ? AND IFNULL(vendorId, '') = IFNULL(?, '')`)
    .get(candidateId, requisitionId, vendorId);
  if (exists) fail(409, 'already-submitted', 'this candidate has already been submitted to this JD by this vendor');
  const owner = db.prepare('SELECT id, vendorId FROM submissions WHERE candidateId = ? AND requisitionId = ? AND isOwner = 1')
    .get(candidateId, requisitionId);
  const id = newId('sub');
  const timestamp = now();
  db.prepare(`INSERT INTO submissions
    (id, candidateId, requisitionId, vendorId, rateAmount, rateCurrency, ratePeriod, isOwner, submittedAt, updatedAt)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, candidateId, requisitionId, vendorId, rate?.amount ?? null, rate?.currency ?? null, rate?.period ?? null,
      owner ? 0 : 1, timestamp, timestamp);
  if (!owner) db.prepare('DELETE FROM matches WHERE candidateId = ? AND requisitionId = ?').run(candidateId, requisitionId);
  return {
    submission: db.prepare('SELECT * FROM submissions WHERE id = ?').get(id),
    ownerConflict: owner ? { submissionId: owner.id, vendorId: owner.vendorId } : undefined,
  };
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
      base64: z.string().min(1).max(17_000_000).regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/),
      vendorId: z.string().min(1).optional(),
      requisitionId: z.string().min(1).optional(),
      rate: rateSchema.optional(),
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
      if (data.requisitionId) {
        const result = db.transaction(() => {
          const created = createSubmissionTx(db, {
            candidateId: duplicate.candidateId,
            requisitionId: data.requisitionId,
            vendorId: data.vendorId,
            rate: data.rate,
          });
          audit(db, 'submission.create', 'submission', created.submission.id, { fields: ['candidateId', 'requisitionId', 'vendorId', ...(data.rate ? ['rate'] : [])] });
          return created;
        })();
        submission = result.submission;
      }
      return res.json({ ok: true, status: 'duplicate-file', candidateId: duplicate.candidateId, documentId: duplicate.id, ...(submission ? { submission } : {}), injectionMarkers: extraction.injectionMarkers ?? [] });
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
    const status = identity.action === 'review' ? 'review' : identity.action === 'attach' ? 'attached' : 'created';
    let submission;
    const result = db.transaction(() => {
      if (identity.action !== 'attach') {
        db.prepare(`INSERT INTO candidates (id, displayName, nameKey, email, phoneKey, facts, createdAt, updatedAt)
          VALUES (?, ?, ?, ?, ?, '{}', ?, ?)`)
          .run(candidateId, displayName, candidateNameKey, contacts.email, contacts.phoneKey, timestamp, timestamp);
      }
      db.prepare(`INSERT INTO documents
        (id, candidateId, sha256, fileName, fileType, text, injectionMarkers, reviewReason, reviewCandidateId, createdAt)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(documentId, candidateId, sha256, path.basename(data.fileName), extraction.type, extraction.text,
          JSON.stringify(extraction.injectionMarkers ?? []), identity.action === 'review' ? identity.reason : null,
          identity.action === 'review' ? identity.candidateId : null, timestamp);
      if (data.requisitionId) {
        const created = createSubmissionTx(db, {
          candidateId,
          requisitionId: data.requisitionId,
          vendorId: data.vendorId,
          rate: data.rate,
        });
        submission = created.submission;
        audit(db, 'submission.create', 'submission', submission.id, { fields: ['candidateId', 'requisitionId', 'vendorId', ...(data.rate ? ['rate'] : [])] });
      }
      audit(db, 'document.ingest', 'document', documentId, {
        documentId, candidateId, status, fileType: extraction.type,
      });
      return true;
    });
    result();
    res.status(201).json({
      ok: true, status, candidateId, documentId, ...(submission ? { submission } : {}),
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
      db.prepare('DELETE FROM matches WHERE candidateId = ?').run(into);
      for (const [requisitionId, owner] of electedOwner) {
        const chosen = db.prepare(`SELECT id FROM submissions WHERE candidateId = ? AND requisitionId = ?
          AND IFNULL(vendorId, '') = IFNULL(?, '')`).get(into, requisitionId, owner.vendorId);
        if (chosen) db.prepare('UPDATE submissions SET isOwner = CASE WHEN id = ? THEN 1 ELSE 0 END WHERE candidateId = ? AND requisitionId = ?')
          .run(chosen.id, into, requisitionId);
      }
      db.prepare('DELETE FROM candidates WHERE id = ?').run(from);
      audit(db, 'candidate.merge', 'candidate', into, { from, into });
    })();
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
        db.prepare('DELETE FROM matches WHERE candidateId = ? AND requisitionId = ?').run(old.candidateId, old.requisitionId);
        if (data.stage && data.stage !== old.stage) {
          audit(db, 'submission.stage', 'submission', id, { from: old.stage, to: data.stage });
        }
        if (rateChanged) audit(db, 'submission.rate', 'submission', id, { fields: ['rate'] });
      })();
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
          SELECT d2.rowid FROM documents d2 WHERE d2.candidateId = ca.id ORDER BY d2.createdAt DESC, d2.rowid DESC LIMIT 1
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
    res.status(201).json({
      ok: true,
      requisition: { ...db.prepare('SELECT * FROM requisitions WHERE id = ?').get(id), requirements, gates: {} },
      suggested: true,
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
    res.json({ ok: true, requisition: { ...row, requirements: JSON.parse(row.requirements), gates: JSON.parse(row.gates) } });
  }));
}
