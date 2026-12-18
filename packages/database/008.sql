CREATE TABLE account_factors (
  user_id uuid PRIMARY KEY REFERENCES passkeys(user_id),
  sealed bytea NOT NULL,
  pending_session text,
  pending_until timestamptz,
  last_step bigint,
  recovery_hash text UNIQUE,
  CHECK ((last_step IS NULL AND pending_session IS NOT NULL AND pending_until IS NOT NULL AND recovery_hash IS NULL)
      OR (last_step IS NOT NULL AND pending_session IS NULL AND pending_until IS NULL AND recovery_hash IS NOT NULL))
);
CREATE INDEX active_catalog_prices ON products(price,id) WHERE active;
