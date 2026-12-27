CREATE TABLE auth_accounts (email TEXT PRIMARY KEY, password_hash TEXT NOT NULL);
CREATE TABLE auth_sessions (token_hash TEXT PRIMARY KEY, email TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE INDEX auth_sessions_email ON auth_sessions(email);
CREATE TABLE auth_invites (token_hash TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, expires INTEGER NOT NULL);
CREATE TABLE auth_attempts (bucket TEXT PRIMARY KEY, count INTEGER NOT NULL, expires INTEGER NOT NULL);
