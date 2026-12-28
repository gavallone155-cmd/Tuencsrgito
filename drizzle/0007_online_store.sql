ALTER TABLE products ADD COLUMN barcode TEXT;
CREATE UNIQUE INDEX products_barcode_unique ON products(barcode) WHERE barcode IS NOT NULL;

CREATE TABLE shop_customers (
  email TEXT PRIMARY KEY,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  password_hash TEXT NOT NULL
);
CREATE TABLE shop_sessions (
  token_hash TEXT PRIMARY KEY,
  email TEXT NOT NULL REFERENCES shop_customers(email),
  expires INTEGER NOT NULL
);
CREATE INDEX shop_sessions_expiry ON shop_sessions(expires);

CREATE TABLE shop_orders (
  id TEXT PRIMARY KEY,
  created TEXT NOT NULL,
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  customer_account TEXT,
  method TEXT NOT NULL CHECK (method IN ('store', 'zelle')),
  status TEXT NOT NULL CHECK (status IN ('pending', 'confirmed', 'rejected')),
  total_cents INTEGER NOT NULL,
  items TEXT NOT NULL,
  proof TEXT,
  proof_type TEXT,
  reviewed_by TEXT,
  reviewed_at TEXT
);
CREATE INDEX shop_orders_customer ON shop_orders(customer_account, created);

CREATE TABLE shop_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
