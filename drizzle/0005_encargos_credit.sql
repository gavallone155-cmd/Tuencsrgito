ALTER TABLE sales ADD COLUMN credit_due TEXT;
--> statement-breakpoint
CREATE TABLE encargos (id TEXT PRIMARY KEY, customer TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', items TEXT NOT NULL, platform TEXT NOT NULL, reference TEXT NOT NULL DEFAULT '', total_cents INTEGER NOT NULL CHECK(total_cents>0), cost_cents INTEGER, status TEXT NOT NULL CHECK(status IN ('pending','ordered','transit','ready','delivered','cancelled')), expected TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '', created TEXT NOT NULL, rev INTEGER NOT NULL DEFAULT 1);
--> statement-breakpoint
CREATE TABLE account_payments (id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('sale','encargo')), target TEXT NOT NULL, amount INTEGER NOT NULL CHECK(amount>0), method TEXT NOT NULL, reference TEXT NOT NULL DEFAULT '', created TEXT NOT NULL, seller TEXT NOT NULL);
--> statement-breakpoint
CREATE INDEX account_payments_target ON account_payments(kind,target);
--> statement-breakpoint
CREATE INDEX account_payments_created ON account_payments(created);
