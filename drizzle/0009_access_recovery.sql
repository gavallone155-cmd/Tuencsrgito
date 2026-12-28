CREATE TABLE IF NOT EXISTS auth_backup_codes (
  token_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS auth_backup_codes_email ON auth_backup_codes(email);
