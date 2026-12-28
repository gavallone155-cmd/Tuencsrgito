CREATE TABLE IF NOT EXISTS employee_payments (
 id TEXT PRIMARY KEY,
 employee TEXT NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('Sueldo','Adelanto','Bono','Comisión','Otro')),
 day TEXT NOT NULL,
 period TEXT NOT NULL,
 amount REAL NOT NULL CHECK(amount>0),
 method TEXT NOT NULL,
 reference TEXT NOT NULL DEFAULT '',
 created_by TEXT NOT NULL,
 created_at TEXT NOT NULL,
 voided_at TEXT,
 voided_by TEXT,
 void_reason TEXT
);
CREATE INDEX IF NOT EXISTS employee_payments_day ON employee_payments(day);
