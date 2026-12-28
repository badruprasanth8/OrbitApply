export const HIRING_SCHEMA_VERSION = 3;

export const HIRING_SCHEMA_SQL = `
CREATE TABLE clients (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, archivedAt TEXT, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
);
CREATE TABLE projects (
  id TEXT PRIMARY KEY, clientId TEXT NOT NULL REFERENCES clients(id), name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','on_hold','closed')),
  location TEXT, archivedAt TEXT, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
);
CREATE TABLE teams (
  id TEXT PRIMARY KEY, projectId TEXT NOT NULL REFERENCES projects(id), name TEXT NOT NULL,
  leadName TEXT, archivedAt TEXT, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
);
CREATE TABLE vendors (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, contactName TEXT, contactEmail TEXT,
  archivedAt TEXT, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
);
CREATE TABLE requisitions (
  id TEXT PRIMARY KEY, projectId TEXT NOT NULL REFERENCES projects(id), teamId TEXT REFERENCES teams(id),
  title TEXT NOT NULL, jdText TEXT NOT NULL, openings INTEGER NOT NULL DEFAULT 1 CHECK (openings > 0),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','open','on_hold','filled','closed')),
  requirements TEXT NOT NULL DEFAULT '[]', gates TEXT NOT NULL DEFAULT '{}', reviewedAt TEXT,
  revision INTEGER NOT NULL DEFAULT 1, archivedAt TEXT, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
);
CREATE TABLE candidates (
  id TEXT PRIMARY KEY, displayName TEXT NOT NULL, nameKey TEXT NOT NULL, email TEXT, phoneKey TEXT,
  facts TEXT NOT NULL DEFAULT '{}', archivedAt TEXT, createdAt TEXT NOT NULL, updatedAt TEXT NOT NULL
);
CREATE TABLE documents (
  id TEXT PRIMARY KEY, candidateId TEXT REFERENCES candidates(id) ON DELETE CASCADE,
  sha256 TEXT NOT NULL UNIQUE, fileName TEXT NOT NULL, fileType TEXT NOT NULL, text TEXT NOT NULL,
  injectionMarkers TEXT NOT NULL DEFAULT '[]', reviewReason TEXT,
  reviewCandidateId TEXT REFERENCES candidates(id) ON DELETE SET NULL, createdAt TEXT NOT NULL
);
CREATE TABLE submissions (
  id TEXT PRIMARY KEY, candidateId TEXT NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  requisitionId TEXT NOT NULL REFERENCES requisitions(id), vendorId TEXT REFERENCES vendors(id),
  rateAmount REAL, rateCurrency TEXT, ratePeriod TEXT CHECK (ratePeriod IN ('hour','day','month','year')),
  stage TEXT NOT NULL DEFAULT 'received'
    CHECK (stage IN ('received','shortlisted','interview','offer','placed','rejected','withdrawn')),
  isOwner INTEGER NOT NULL DEFAULT 0, submittedAt TEXT NOT NULL, updatedAt TEXT NOT NULL
);
CREATE UNIQUE INDEX submissions_once ON submissions(candidateId, requisitionId, IFNULL(vendorId,''));
CREATE UNIQUE INDEX submissions_owner ON submissions(candidateId, requisitionId) WHERE isOwner = 1;
CREATE TABLE matches (
  requisitionId TEXT NOT NULL REFERENCES requisitions(id) ON DELETE CASCADE,
  candidateId TEXT NOT NULL REFERENCES candidates(id) ON DELETE CASCADE,
  documentId TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  requisitionRevision INTEGER NOT NULL, engineVersion TEXT NOT NULL,
  score INTEGER NOT NULL, gateRank INTEGER NOT NULL CHECK (gateRank IN (0,1,2)),
  result TEXT NOT NULL, createdAt TEXT NOT NULL, PRIMARY KEY (requisitionId, candidateId)
);
CREATE TABLE audit_log (
  seq INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, action TEXT NOT NULL,
  entityType TEXT NOT NULL, entityId TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '{}'
);
CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_log BEGIN SELECT RAISE(ABORT,'audit_log is append-only'); END;
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_log BEGIN SELECT RAISE(ABORT,'audit_log is append-only'); END;
CREATE INDEX projects_client ON projects(clientId);
CREATE INDEX teams_project ON teams(projectId);
CREATE INDEX requisitions_project ON requisitions(projectId, status);
CREATE INDEX candidates_email ON candidates(email);
CREATE INDEX candidates_phone ON candidates(phoneKey);
CREATE INDEX candidates_name ON candidates(nameKey);
CREATE INDEX documents_candidate ON documents(candidateId);
CREATE INDEX submissions_requisition ON submissions(requisitionId, stage);
CREATE INDEX matches_rank ON matches(requisitionId, gateRank, score DESC, candidateId);
CREATE VIRTUAL TABLE documents_fts USING fts5(text, content='documents', content_rowid='rowid');
CREATE TRIGGER documents_ai AFTER INSERT ON documents BEGIN
  INSERT INTO documents_fts(rowid, text) VALUES (new.rowid, new.text); END;
CREATE TRIGGER documents_ad AFTER DELETE ON documents BEGIN
  INSERT INTO documents_fts(documents_fts, rowid, text) VALUES ('delete', old.rowid, old.text); END;
CREATE TRIGGER documents_au AFTER UPDATE OF text ON documents BEGIN
  INSERT INTO documents_fts(documents_fts, rowid, text) VALUES ('delete', old.rowid, old.text);
  INSERT INTO documents_fts(rowid, text) VALUES (new.rowid, new.text); END;
`;

export function migrateHiringDb(db) {
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  const version = db.pragma('user_version', { simple: true });
  if (version > HIRING_SCHEMA_VERSION) throw new Error('hiring database was created by a newer app version');
  if (version === 0) {
    db.transaction(() => {
      db.exec(HIRING_SCHEMA_SQL);
      db.pragma('user_version = 1');
    })();
  }
  if (db.pragma('user_version', { simple: true }) === 1) {
    db.transaction(() => {
      db.exec('ALTER TABLE submissions ADD COLUMN ownerReason TEXT');
      db.pragma('user_version = 2');
    })();
  }
  if (db.pragma('user_version', { simple: true }) === 2) {
    db.transaction(() => {
      db.exec('ALTER TABLE documents ADD COLUMN expiresAt TEXT');
      db.pragma('user_version = 3');
    })();
  }
}
