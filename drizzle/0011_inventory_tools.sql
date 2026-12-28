CREATE TABLE IF NOT EXISTS product_photos (
  id TEXT PRIMARY KEY,
  jpeg_base64 TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sale_changes (
  id TEXT PRIMARY KEY,
  sale_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('edit','void')),
  changed_at TEXT NOT NULL,
  changed_by TEXT NOT NULL,
  reason TEXT NOT NULL,
  previous_customer TEXT,
  previous_payment TEXT
);
CREATE INDEX IF NOT EXISTS sale_changes_history ON sale_changes(sale_id,changed_at);
CREATE UNIQUE INDEX IF NOT EXISTS sale_changes_void ON sale_changes(sale_id) WHERE action='void';
CREATE VIEW IF NOT EXISTS active_sales AS
SELECT s.* FROM sales s
WHERE NOT EXISTS (SELECT 1 FROM sale_changes c WHERE c.sale_id=s.id AND c.action='void');
