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
ALTER TABLE shop_orders ADD COLUMN shipping_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE shop_orders ADD COLUMN discount_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE shop_orders ADD COLUMN promo_code TEXT NOT NULL DEFAULT '';
ALTER TABLE shop_orders ADD COLUMN wallet_cents INTEGER NOT NULL DEFAULT 0;

CREATE TRIGGER shop_order_guard BEFORE INSERT ON shop_orders
BEGIN
 SELECT CASE WHEN NEW.wallet_cents<0 OR NEW.wallet_cents>NEW.total_cents OR
  (NEW.wallet_cents>0 AND (NEW.customer_account IS NULL OR NEW.wallet_cents>coalesce((SELECT sum(cents) FROM wallet_entries WHERE email=NEW.customer_account),0)))
 THEN RAISE(ABORT,'wallet_balance') END;
 SELECT CASE WHEN NEW.promo_code<>'' AND NOT EXISTS(
  SELECT 1 FROM shop_promotions p WHERE p.code=NEW.promo_code AND p.active=1 AND
   NEW.discount_cents=CASE p.kind
    WHEN 'shipping' THEN CASE WHEN NEW.delivery='delivery' THEN NEW.shipping_cents ELSE -1 END
    WHEN 'fixed' THEN min(p.amount,NEW.total_cents-NEW.shipping_cents+NEW.discount_cents)
    WHEN 'percent' THEN round((NEW.total_cents-NEW.shipping_cents+NEW.discount_cents)*p.amount/100.0)
   END AND
   (p.first_only=0 OR (NEW.customer_account IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM shop_orders o WHERE o.customer_account=NEW.customer_account AND o.status<>'rejected'
    AND NOT EXISTS (SELECT 1 FROM sale_changes v WHERE v.sale_id=o.id AND v.action='void')
    AND (p.kind<>'shipping' OR o.delivery='delivery' OR json_extract(o.items,'$[0].checkout.shipping') IS NOT NULL)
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

CREATE TRIGGER shop_order_wallet_void_refund AFTER INSERT ON sale_changes WHEN NEW.action='void'
BEGIN
 INSERT OR IGNORE INTO wallet_entries
 SELECT 'refund:'||id,customer_account,wallet_cents,'Crédito devuelto por venta anulada',NEW.changed_at
 FROM shop_orders WHERE id=NEW.sale_id AND wallet_cents>0;
END;

CREATE VIEW sale_payment_allocations AS
 SELECT id,created,seller,method,total-coalesce(json_extract(payment_json,'$.walletCents'),0)/100.0 AS amount
 FROM active_sales WHERE method<>'Billetera'
 UNION ALL
 SELECT id,created,seller,'Billetera',json_extract(payment_json,'$.walletCents')/100.0
 FROM active_sales WHERE json_extract(payment_json,'$.walletCents')>0;
