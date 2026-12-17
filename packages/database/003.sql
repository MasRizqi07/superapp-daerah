CREATE TABLE cashier_requests (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users,
  store_id int NOT NULL REFERENCES stores,
  name text NOT NULL,
  requested_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now()+interval '10 minutes',
  approved_at timestamptz,
  closed_at timestamptz,
  approved_by uuid REFERENCES users,
  closed_by uuid REFERENCES users
);
CREATE UNIQUE INDEX cashier_open_user ON cashier_requests(user_id) WHERE closed_at IS NULL;
CREATE INDEX cashier_store ON cashier_requests(store_id,requested_at DESC) WHERE closed_at IS NULL;
