CREATE TABLE staff (email TEXT PRIMARY KEY, role TEXT NOT NULL);
--> statement-breakpoint
CREATE TABLE threads (id TEXT PRIMARY KEY, secret TEXT NOT NULL UNIQUE, name TEXT NOT NULL, pending INTEGER NOT NULL, updated INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE messages (id INTEGER PRIMARY KEY, thread TEXT NOT NULL, agent INTEGER NOT NULL, body TEXT NOT NULL, ts INTEGER NOT NULL);
--> statement-breakpoint
CREATE INDEX messages_thread ON messages(thread,id);
--> statement-breakpoint
ALTER TABLE products ADD COLUMN cost REAL;
--> statement-breakpoint
ALTER TABLE sales ADD COLUMN seller TEXT;
--> statement-breakpoint
ALTER TABLE sales ADD COLUMN margin REAL;
