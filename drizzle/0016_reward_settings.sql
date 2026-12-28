CREATE TABLE IF NOT EXISTS reward_policy (
 id INTEGER PRIMARY KEY CHECK(id=1), enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
 per_usd INTEGER NOT NULL CHECK(per_usd BETWEEN 1 AND 100),
 goal INTEGER NOT NULL CHECK(goal BETWEEN 1 AND 100000),
 reward INTEGER NOT NULL CHECK(reward BETWEEN 1 AND 100000),
 actor TEXT, revision INTEGER NOT NULL, CHECK(per_usd*reward<=100*goal)
);
INSERT OR IGNORE INTO reward_policy VALUES(1,1,1,100,100,NULL,0);
CREATE TABLE IF NOT EXISTS reward_changes (
 revision INTEGER PRIMARY KEY, actor TEXT NOT NULL, updated TEXT NOT NULL,
 enabled INTEGER NOT NULL, per_usd INTEGER NOT NULL, goal INTEGER NOT NULL, reward INTEGER NOT NULL
);
CREATE TRIGGER IF NOT EXISTS reward_log AFTER UPDATE ON reward_policy
BEGIN
 INSERT INTO reward_changes VALUES(NEW.revision,NEW.actor,datetime('now'),NEW.enabled,NEW.per_usd,NEW.goal,NEW.reward);
END;
CREATE TABLE IF NOT EXISTS reward_units (
 event_id TEXT PRIMARY KEY, email TEXT NOT NULL, sale_id TEXT NOT NULL, units INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS reward_units_email ON reward_units(email);
CREATE INDEX IF NOT EXISTS reward_units_sale ON reward_units(sale_id);
CREATE TABLE IF NOT EXISTS reward_lots (
 seq INTEGER PRIMARY KEY, event_id TEXT UNIQUE NOT NULL, email TEXT NOT NULL, units INTEGER NOT NULL,
 cents INTEGER NOT NULL, remaining INTEGER NOT NULL CHECK(remaining>=0)
);
CREATE INDEX IF NOT EXISTS reward_lots_by_email ON reward_lots(email,seq);
-- One hundred units represent one point. Carry over all existing purchases without paying twice.
INSERT OR IGNORE INTO reward_units SELECT event_id,email,sale_id,spend_cents FROM loyalty_spend;
INSERT OR IGNORE INTO reward_lots(event_id,email,units,cents,remaining)
 SELECT 'opening:'||email,email,10000,100,sum(units)/10000 FROM reward_units
 WHERE NOT EXISTS(SELECT 1 FROM reward_lots) GROUP BY email HAVING sum(units)>=10000;
DROP TRIGGER IF EXISTS loyalty_award;
DROP VIEW IF EXISTS loyalty_progress;
CREATE VIEW loyalty_progress AS
 SELECT u.email,u.units-coalesce(r.used,0) AS available,(u.units-coalesce(r.used,0))/100 AS points,coalesce(r.earned,0) AS earned_cents
 FROM (SELECT email,sum(units) units FROM reward_units GROUP BY email) u
 LEFT JOIN (SELECT email,sum(units*remaining) used,sum(cents*remaining) earned FROM reward_lots GROUP BY email) r ON u.email=r.email;
-- Reverse the newest redemptions first, at their own original rates.
CREATE VIEW IF NOT EXISTS reward_reversals AS
 SELECT seq,email,cents,min(remaining,max(0,(needed-newer+units-1)/units)) AS qty FROM (
 SELECT l.*, -p.available needed,
 coalesce(sum(l.units*l.remaining) OVER(PARTITION BY l.email ORDER BY l.seq DESC ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING),0) newer
 FROM reward_lots l JOIN loyalty_progress p ON l.email=p.email WHERE p.available<0 AND l.remaining>0);
CREATE TRIGGER loyalty_award AFTER INSERT ON loyalty_spend
BEGIN
 INSERT INTO reward_units SELECT NEW.event_id,NEW.email,NEW.sale_id,
 CASE WHEN NEW.spend_cents<0 THEN -coalesce((SELECT sum(units) FROM reward_units WHERE sale_id=NEW.sale_id AND email=NEW.email),0)
 ELSE NEW.spend_cents*enabled*per_usd END FROM reward_policy WHERE id=1;
 INSERT INTO reward_lots(event_id,email,units,cents,remaining)
 SELECT NEW.event_id,NEW.email,goal*100,reward,available/(goal*100)
 FROM loyalty_progress CROSS JOIN reward_policy WHERE email=NEW.email AND enabled=1 AND NEW.spend_cents>0 AND available>=goal*100;
 INSERT INTO wallet_entries(id,email,cents,note,created)
 SELECT 'loyalty:'||NEW.event_id,NEW.email,remaining*cents,'Canje automático de puntos',NEW.created FROM reward_lots WHERE event_id=NEW.event_id;
 INSERT INTO wallet_entries(id,email,cents,note,created)
 SELECT 'loyalty:'||NEW.event_id,NEW.email,-sum(qty*cents),'Ajuste de puntos por anulación',NEW.created
 FROM reward_reversals WHERE email=NEW.email AND NEW.spend_cents<0 HAVING sum(qty*cents)>0;
 UPDATE reward_lots SET remaining=remaining-r.qty FROM reward_reversals r WHERE reward_lots.seq=r.seq AND r.email=NEW.email AND NEW.spend_cents<0;
END;
