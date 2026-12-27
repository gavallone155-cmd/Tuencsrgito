ALTER TABLE sales ADD COLUMN customer_json TEXT;
--> statement-breakpoint
ALTER TABLE sales ADD COLUMN payment_json TEXT;
--> statement-breakpoint
ALTER TABLE sales ADD COLUMN subtotal REAL;
--> statement-breakpoint
ALTER TABLE sales ADD COLUMN discount REAL NOT NULL DEFAULT 0;
--> statement-breakpoint
CREATE TABLE customers (id TEXT PRIMARY KEY, name TEXT NOT NULL, document TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', updated TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE receipts (number INTEGER PRIMARY KEY AUTOINCREMENT, sale_id TEXT NOT NULL UNIQUE);
