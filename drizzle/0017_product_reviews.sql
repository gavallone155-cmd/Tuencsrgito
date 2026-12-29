CREATE TABLE IF NOT EXISTS product_reviews (
 product TEXT NOT NULL,
 email TEXT NOT NULL REFERENCES shop_customers(email),
 stars INTEGER NOT NULL CHECK(stars BETWEEN 1 AND 5),
 comment TEXT NOT NULL CHECK(length(comment)<=500),
 updated TEXT NOT NULL,
 PRIMARY KEY(product,email)
);
CREATE VIEW IF NOT EXISTS review_purchases AS
 SELECT s.id,coalesce(o.customer_account,json_extract(s.payment_json,'$.loyaltyEmail')) AS buyer,s.items
 FROM active_sales s LEFT JOIN shop_orders o ON o.id=s.id
 WHERE (o.status='confirmed' OR (o.id IS NULL AND s.method<>'Crédito' AND json_extract(s.payment_json,'$.loyaltyEmail') IS NOT NULL));
CREATE VIEW IF NOT EXISTS verified_reviews AS
 SELECT r.* FROM product_reviews r WHERE EXISTS (
 SELECT 1 FROM review_purchases p,json_each(p.items) j
 WHERE p.buyer=r.email AND json_extract(j.value,'$.id')=r.product
 );
