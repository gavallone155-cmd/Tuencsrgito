CREATE TABLE IF NOT EXISTS loyalty_spend (
 event_id TEXT PRIMARY KEY,
 sale_id TEXT NOT NULL REFERENCES sales(id),
 email TEXT NOT NULL REFERENCES shop_customers(email),
 spend_cents INTEGER NOT NULL,
 created TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS loyalty_by_email ON loyalty_spend(email);
CREATE INDEX IF NOT EXISTS loyalty_by_sale ON loyalty_spend(sale_id);

-- Carry cents between purchases. Each complete $100 earns $1 in the wallet.
CREATE VIEW IF NOT EXISTS loyalty_progress AS
 SELECT email, sum(spend_cents) AS spend_cents,
        (sum(spend_cents)/100)%100 AS points,
        (sum(spend_cents)/10000)*100 AS earned_cents
 FROM loyalty_spend GROUP BY email;

CREATE TRIGGER IF NOT EXISTS loyalty_award AFTER INSERT ON loyalty_spend
BEGIN
 INSERT INTO wallet_entries(id,email,cents,note,created)
 SELECT 'loyalty:'||NEW.event_id,NEW.email,delta,
        CASE WHEN delta>0 THEN 'Canje automático de puntos' ELSE 'Ajuste de puntos por anulación' END,
        NEW.created
 FROM (
   SELECT (sum(spend_cents)/10000-(sum(spend_cents)-NEW.spend_cents)/10000)*100 AS delta
   FROM loyalty_spend WHERE email=NEW.email
 ) WHERE delta<>0;
END;

CREATE TRIGGER IF NOT EXISTS loyalty_web AFTER UPDATE OF status ON shop_orders
WHEN OLD.status='pending' AND NEW.status='confirmed' AND NEW.customer_account IS NOT NULL
BEGIN
 INSERT INTO loyalty_spend
 SELECT 'web:'||NEW.id,NEW.id,NEW.customer_account,
        max(0,NEW.total_cents-NEW.wallet_cents-
          CASE WHEN json_extract(NEW.items,'$[0].checkout.freeShipping')=1 THEN 0
               ELSE coalesce(json_extract(NEW.items,'$[0].checkout.shipping.fee'),0) END),
        NEW.reviewed_at
 WHERE EXISTS (SELECT 1 FROM active_sales WHERE id=NEW.id);
END;

CREATE TRIGGER IF NOT EXISTS loyalty_pos AFTER INSERT ON sales
WHEN NEW.method<>'Crédito' AND json_extract(NEW.payment_json,'$.loyaltyEmail') IS NOT NULL
BEGIN
 INSERT INTO loyalty_spend VALUES('pos:'||NEW.id,NEW.id,json_extract(NEW.payment_json,'$.loyaltyEmail'),
   CAST(round(NEW.total*100) AS INTEGER),NEW.created);
END;

CREATE TRIGGER IF NOT EXISTS loyalty_payment AFTER INSERT ON account_payments WHEN NEW.kind='sale'
BEGIN
 INSERT INTO loyalty_spend
 SELECT 'payment:'||NEW.id,s.id,json_extract(s.payment_json,'$.loyaltyEmail'),NEW.amount,NEW.created
 FROM active_sales s WHERE s.id=NEW.target AND s.method='Crédito'
 AND json_extract(s.payment_json,'$.loyaltyEmail') IS NOT NULL;
END;

CREATE TRIGGER IF NOT EXISTS loyalty_void AFTER INSERT ON sale_changes WHEN NEW.action='void'
BEGIN
 INSERT INTO loyalty_spend
 SELECT 'void:'||NEW.sale_id,NEW.sale_id,email,-sum(spend_cents),NEW.changed_at
 FROM loyalty_spend WHERE sale_id=NEW.sale_id GROUP BY email HAVING sum(spend_cents)>0;
END;
