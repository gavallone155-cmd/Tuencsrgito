CREATE TABLE IF NOT EXISTS catalog_version (
  id INTEGER PRIMARY KEY CHECK (id=1),
  version INTEGER NOT NULL
);
INSERT OR IGNORE INTO catalog_version VALUES(1,1);
CREATE TRIGGER IF NOT EXISTS catalog_insert AFTER INSERT ON products
BEGIN
  UPDATE catalog_version SET version=version+1 WHERE id=1;
END;
CREATE TRIGGER IF NOT EXISTS catalog_update AFTER UPDATE OF n,c,p,img,stock,promo ON products
BEGIN
  UPDATE catalog_version SET version=version+1 WHERE id=1;
END;
CREATE TRIGGER IF NOT EXISTS catalog_delete AFTER DELETE ON products
BEGIN
  UPDATE catalog_version SET version=version+1 WHERE id=1;
END;
