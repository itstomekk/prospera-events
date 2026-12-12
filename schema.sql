-- D1 schema for Prospera.events. Same table and column names as the old Supabase project.
-- Booleans are INTEGER 0/1, jsonb and text[] columns are JSON text. Timestamps are ISO 8601 UTC strings.

CREATE TABLE IF NOT EXISTS sources (
  id TEXT PRIMARY KEY,
  url TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  source_type TEXT NOT NULL DEFAULT 'recurring',
  last_scraped_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  date TEXT NOT NULL,
  end_date TEXT,
  location TEXT,
  description TEXT,
  organizer TEXT,
  source_url TEXT,
  source_id TEXT,
  fingerprint TEXT NOT NULL,
  raw_data TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  published INTEGER NOT NULL DEFAULT 0,
  tags TEXT DEFAULT '[]',
  emoji TEXT,
  in_prospera INTEGER NOT NULL DEFAULT 0,
  view_count INTEGER NOT NULL DEFAULT 0,
  external_provider TEXT,
  external_calendar_id TEXT,
  external_event_id TEXT,
  external_url TEXT,
  external_updated_at TEXT,
  last_synced_at TEXT,
  sync_hash TEXT,
  deleted_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_events_date ON events(date);
CREATE INDEX IF NOT EXISTS idx_events_published_date ON events(published, date);
CREATE INDEX IF NOT EXISTS idx_events_fingerprint ON events(fingerprint);
CREATE UNIQUE INDEX IF NOT EXISTS events_external_identity_uidx
  ON events(external_provider, external_calendar_id, external_event_id)
  WHERE external_provider IS NOT NULL AND external_calendar_id IS NOT NULL AND external_event_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS scrape_logs (
  id TEXT PRIMARY KEY,
  source_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  events_found INTEGER DEFAULT 0,
  events_added INTEGER DEFAULT 0,
  events_updated INTEGER DEFAULT 0,
  error_message TEXT,
  started_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_scrape_logs_started ON scrape_logs(started_at);

CREATE TABLE IF NOT EXISTS event_audit_log (
  id TEXT PRIMARY KEY,
  event_id TEXT,
  action TEXT NOT NULL,
  actor TEXT,
  before_json TEXT,
  after_json TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS event_audit_log_event_id_idx ON event_audit_log(event_id);

-- New tables (not in the old project): admin sessions, magic-link tokens, rate limits.
CREATE TABLE IF NOT EXISTS admin_sessions (
  id TEXT PRIMARY KEY,
  via TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS login_tokens (
  token_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  used_at TEXT
);

CREATE TABLE IF NOT EXISTS rate_limits (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  window_start INTEGER NOT NULL
);
