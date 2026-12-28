CREATE TABLE shop_promotions (
 code TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('shipping','percent','fixed')),
 amount INTEGER NOT NULL, first_only INTEGER NOT NULL, active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE wallet_entries (
 id TEXT PRIMARY KEY, email TEXT NOT NULL REFERENCES shop_customers(email),
 cents INTEGER NOT NULL CHECK(cents<>0), note TEXT NOT NULL, created TEXT NOT NULL
);
CREATE INDEX wallet_customer ON wallet_entries(email,created);
ALTER TABLE shop_orders ADD COLUMN delivery TEXT NOT NULL DEFAULT 'pickup';
ALTER TABLE shop_orders ADD COLUMN address TEXT NOT NULL DEFAULT '';
ALTER TABLE shop_orders ADD COLUMN shipping_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE shop_orders ADD COLUMN discount_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE shop_orders ADD COLUMN promo_code TEXT NOT NULL DEFAULT '';
ALTER TABLE shop_orders ADD COLUMN wallet_cents INTEGER NOT NULL DEFAULT 0;

CREATE TRIGGER shop_order_guard BEFORE INSERT ON shop_orders
BEGIN
 SELECT CASE WHEN NEW.wallet_cents<0 OR NEW.wallet_cents>NEW.total_cents OR
  (NEW.wallet_cents>0 AND (NEW.customer_account IS NULL OR NEW.wallet_cents>coalesce((SELECT sum(cents) FROM wallet_entries WHERE email=NEW.customer_account),0)))
 THEN RAISE(ABORT,'wallet_balance') END;
 SELECT CASE WHEN NEW.delivery='delivery' AND NOT EXISTS(
  SELECT 1 FROM shop_settings WHERE key='delivery_cents' AND CAST(value AS INTEGER)=NEW.shipping_cents
 ) THEN RAISE(ABORT,'delivery_changed') END;
 SELECT CASE WHEN NEW.promo_code<>'' AND NOT EXISTS(
  SELECT 1 FROM shop_promotions p WHERE p.code=NEW.promo_code AND p.active=1 AND
   NEW.discount_cents=CASE p.kind
    WHEN 'shipping' THEN CASE WHEN NEW.delivery='delivery' THEN NEW.shipping_cents ELSE -1 END
    WHEN 'fixed' THEN min(p.amount,NEW.total_cents-NEW.shipping_cents+NEW.discount_cents)
    WHEN 'percent' THEN round((NEW.total_cents-NEW.shipping_cents+NEW.discount_cents)*p.amount/100.0)
   END AND
   (p.first_only=0 OR (NEW.customer_account IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM shop_orders o WHERE o.customer_account=NEW.customer_account AND o.status<>'rejected'
    AND (p.kind<>'shipping' OR o.delivery='delivery')
   )))
 ) THEN RAISE(ABORT,'promotion_unavailable') END;
END;
CREATE TRIGGER shop_order_wallet_debit AFTER INSERT ON shop_orders WHEN NEW.wallet_cents>0
BEGIN
 INSERT INTO wallet_entries VALUES('debit:'||NEW.id,NEW.customer_account,-NEW.wallet_cents,'Compra web',NEW.created);
END;
CREATE TRIGGER shop_order_wallet_refund AFTER UPDATE OF status ON shop_orders
WHEN OLD.status='pending' AND NEW.status='rejected' AND NEW.wallet_cents>0
BEGIN
 INSERT OR IGNORE INTO wallet_entries VALUES('refund:'||NEW.id,NEW.customer_account,NEW.wallet_cents,'Crédito devuelto por pedido rechazado',NEW.reviewed_at);
END;

ALTER TABLE auth_accounts ADD COLUMN must_change INTEGER NOT NULL DEFAULT 0;
CREATE TABLE customer_offer_devices (endpoint TEXT PRIMARY KEY, subscription TEXT NOT NULL, opt_out TEXT NOT NULL);
CREATE TABLE customer_push_sent (campaign TEXT NOT NULL, endpoint TEXT NOT NULL, PRIMARY KEY(campaign,endpoint));
CREATE TABLE staff_tasks (id TEXT PRIMARY KEY, assignee TEXT NOT NULL, title TEXT NOT NULL, due TEXT NOT NULL, complete INTEGER NOT NULL DEFAULT 0);
ALTER TABLE sales ADD COLUMN correction_rev INTEGER NOT NULL DEFAULT 0;
ALTER TABLE sales ADD COLUMN correction_editor TEXT;
CREATE TABLE sale_correction_log (sale_id TEXT NOT NULL, rev INTEGER NOT NULL, editor TEXT NOT NULL, at TEXT NOT NULL, before_data TEXT NOT NULL, after_data TEXT NOT NULL, PRIMARY KEY(sale_id,rev));
CREATE TRIGGER sales_correction_history AFTER UPDATE OF correction_rev ON sales WHEN NEW.correction_rev>OLD.correction_rev
BEGIN
 INSERT INTO sale_correction_log VALUES(NEW.id,NEW.correction_rev,NEW.correction_editor,strftime('%Y-%m-%dT%H:%M:%fZ','now'),
  json_object('method',OLD.method,'customer',json(OLD.customer_json),'payment',json(OLD.payment_json)),
  json_object('method',NEW.method,'customer',json(NEW.customer_json),'payment',json(NEW.payment_json)));
END;
