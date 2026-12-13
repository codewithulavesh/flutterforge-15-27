BEGIN;
CREATE TABLE IF NOT EXISTS engineer_admission (
  resource_id text PRIMARY KEY,
  tenant_id text NOT NULL,
  lease text NOT NULL,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS engineer_admission_expiration ON engineer_admission (expires_at, tenant_id);
COMMIT;
