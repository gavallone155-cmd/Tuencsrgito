CREATE TABLE IF NOT EXISTS customer_push_devices (
  endpoint TEXT PRIMARY KEY,
  visitor_hash TEXT NOT NULL,
  subscription TEXT NOT NULL,
  updated INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS customer_push_by_visitor ON customer_push_devices(visitor_hash);
