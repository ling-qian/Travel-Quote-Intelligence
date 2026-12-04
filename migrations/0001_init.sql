PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS organizations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS memberships (
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('OWNER','ADMIN','EDITOR','VIEWER')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (organization_id, user_id)
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS quote_cases (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  destination TEXT NOT NULL,
  check_in TEXT NOT NULL,
  check_out TEXT NOT NULL,
  rooms INTEGER NOT NULL CHECK (rooms > 0),
  guests INTEGER NOT NULL CHECK (guests > 0),
  currency TEXT NOT NULL,
  breakfast TEXT NOT NULL CHECK (breakfast IN ('required','preferred','none')),
  cancellation TEXT NOT NULL CHECK (cancellation IN ('flexible','strict','none')),
  revision INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_cases_org_updated ON quote_cases(organization_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS sources (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  case_id TEXT NOT NULL REFERENCES quote_cases(id) ON DELETE CASCADE,
  filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  storage_key TEXT,
  process_consent INTEGER NOT NULL CHECK (process_consent IN (0,1)),
  retention_consent INTEGER NOT NULL CHECK (retention_consent IN (0,1)),
  redaction_confirmed INTEGER NOT NULL CHECK (redaction_confirmed IN (0,1)),
  parse_status TEXT NOT NULL DEFAULT 'RECEIVED',
  model_name TEXT,
  error_message TEXT,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sources_case ON sources(case_id, created_at DESC);

CREATE TABLE IF NOT EXISTS offers (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  case_id TEXT NOT NULL REFERENCES quote_cases(id) ON DELETE CASCADE,
  source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
  supplier TEXT,
  service_kind TEXT NOT NULL DEFAULT 'HOTEL' CHECK (service_kind IN ('HOTEL')),
  currency TEXT,
  quoted_amount REAL,
  amount_type TEXT NOT NULL DEFAULT 'UNKNOWN' CHECK (amount_type IN ('TOTAL','KNOWN_SUBTOTAL','PER_NIGHT','UNKNOWN')),
  conditions_json TEXT NOT NULL DEFAULT '{}',
  fees_json TEXT NOT NULL DEFAULT '[]',
  terms_json TEXT NOT NULL DEFAULT '{}',
  extraction_status TEXT NOT NULL DEFAULT 'DRAFT',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_offers_case ON offers(case_id, created_at DESC);

CREATE TABLE IF NOT EXISTS offer_fields (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  case_id TEXT NOT NULL REFERENCES quote_cases(id) ON DELETE CASCADE,
  offer_id TEXT NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
  field_key TEXT NOT NULL,
  label TEXT NOT NULL,
  value_json TEXT,
  status TEXT NOT NULL CHECK (status IN ('PENDING','UNKNOWN','CONFIRMED','REVISED')),
  critical INTEGER NOT NULL DEFAULT 0 CHECK (critical IN (0,1)),
  evidence_location TEXT,
  evidence_quote TEXT,
  confidence REAL,
  review_reason TEXT,
  reviewed_by TEXT REFERENCES users(id),
  reviewed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (offer_id, field_key)
);
CREATE INDEX IF NOT EXISTS idx_fields_case ON offer_fields(case_id, offer_id);

CREATE TABLE IF NOT EXISTS offer_fees (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  case_id TEXT NOT NULL REFERENCES quote_cases(id) ON DELETE CASCADE,
  offer_id TEXT NOT NULL REFERENCES offers(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  amount REAL,
  currency TEXT,
  charge_basis TEXT NOT NULL DEFAULT 'UNKNOWN' CHECK (charge_basis IN ('PER_STAY','PER_ROOM_PER_NIGHT','PER_PERSON','PER_PERSON_PER_NIGHT','UNKNOWN')),
  pricing_status TEXT NOT NULL CHECK (pricing_status IN ('KNOWN','INCLUDED','EXCLUDED','UNKNOWN')),
  mandatory INTEGER NOT NULL DEFAULT 1 CHECK (mandatory IN (0,1)),
  review_status TEXT NOT NULL CHECK (review_status IN ('PENDING','UNKNOWN','CONFIRMED','REVISED')),
  evidence_location TEXT,
  evidence_quote TEXT,
  review_reason TEXT,
  reviewed_by TEXT REFERENCES users(id),
  reviewed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_offer_fees_case ON offer_fees(case_id, offer_id);

CREATE TABLE IF NOT EXISTS comparisons (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  case_id TEXT NOT NULL REFERENCES quote_cases(id) ON DELETE CASCADE,
  case_revision INTEGER NOT NULL,
  result TEXT NOT NULL CHECK (result IN ('SAME_REQUIREMENT','COMPARABLE_WITH_DIFFERENCES','NOT_COMPARABLE','INSUFFICIENT_DATA')),
  summary_json TEXT NOT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_comparisons_case ON comparisons(case_id, created_at DESC);

CREATE TABLE IF NOT EXISTS approvals (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  case_id TEXT NOT NULL REFERENCES quote_cases(id) ON DELETE CASCADE,
  comparison_id TEXT REFERENCES comparisons(id),
  case_revision INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('PENDING','APPROVED','APPROVED_WITH_EXCEPTIONS','REJECTED')),
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_approvals_case ON approvals(case_id, created_at DESC);

CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY,
  organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  case_id TEXT REFERENCES quote_cases(id) ON DELETE CASCADE,
  actor_user_id TEXT REFERENCES users(id),
  event_type TEXT NOT NULL,
  summary TEXT NOT NULL,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_case ON audit_events(case_id, created_at DESC);
