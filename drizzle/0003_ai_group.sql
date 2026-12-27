CREATE TABLE ai_messages (id INTEGER PRIMARY KEY, room TEXT NOT NULL CHECK(room IN ('owners','team')), sender TEXT NOT NULL, body TEXT NOT NULL, ts INTEGER NOT NULL, bot INTEGER NOT NULL DEFAULT 0);
--> statement-breakpoint
CREATE INDEX ai_messages_room ON ai_messages(room,id);
--> statement-breakpoint
CREATE INDEX ai_messages_sender ON ai_messages(sender,ts);
