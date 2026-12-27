CREATE TABLE admin_push_keys (
  id INTEGER PRIMARY KEY CHECK (id=1),
  public_key TEXT NOT NULL,
  sealed_key TEXT NOT NULL
);
CREATE TABLE admin_push_devices (
  endpoint TEXT PRIMARY KEY,
  email TEXT NOT NULL,
  subscription TEXT NOT NULL,
  updated INTEGER NOT NULL
);
CREATE INDEX admin_push_email ON admin_push_devices(email);
