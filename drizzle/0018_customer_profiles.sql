CREATE TABLE IF NOT EXISTS customer_profiles (
 email TEXT PRIMARY KEY REFERENCES shop_customers(email) ON DELETE CASCADE,
 joined TEXT,
 avatar TEXT NOT NULL DEFAULT '',
 places TEXT NOT NULL DEFAULT '[]',
 revision INTEGER NOT NULL DEFAULT 0
);
CREATE TRIGGER IF NOT EXISTS register_customer_profile AFTER INSERT ON shop_customers
BEGIN
 INSERT OR IGNORE INTO customer_profiles(email,joined) VALUES(NEW.email,datetime('now','-4 hours'));
END;
