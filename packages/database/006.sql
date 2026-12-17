ALTER TABLE products ADD COLUMN active boolean NOT NULL DEFAULT true;
ALTER TABLE products ADD COLUMN preorder_days int NOT NULL DEFAULT 0 CHECK (preorder_days BETWEEN 0 AND 30);

ALTER TABLE orders ADD COLUMN fulfillment text NOT NULL DEFAULT 'PICKUP' CHECK (fulfillment IN ('PICKUP', 'COURIER'));
ALTER TABLE orders ADD COLUMN shipping_fee bigint NOT NULL DEFAULT 0 CHECK (shipping_fee BETWEEN 0 AND 1000000);
ALTER TABLE orders ADD COLUMN delivery_district text;
ALTER TABLE orders ADD COLUMN delivery_address text;
ALTER TABLE orders ADD COLUMN customer_note text;
ALTER TABLE orders ADD COLUMN payment_method text NOT NULL DEFAULT 'CASH' CHECK (payment_method IN ('CASH', 'QRIS', 'VA'));
ALTER TABLE orders ADD COLUMN pickup_code text CHECK (pickup_code IS NULL OR pickup_code ~ '^[0-9]{6}$');
ALTER TABLE orders ADD COLUMN dispute_reason text;
ALTER TABLE orders ADD COLUMN resolution_note text;
ALTER TABLE orders ADD COLUMN settled_at timestamptz;
ALTER TABLE orders ADD CONSTRAINT courier_address_check CHECK (
  fulfillment = 'PICKUP' OR (delivery_district IS NOT NULL AND delivery_address IS NOT NULL)
);

CREATE INDEX mature_settlement ON orders(delivered_at) WHERE status = 'DELIVERED';
CREATE INDEX active_disputes ON orders(created_at DESC) WHERE status = 'DISPUTED';

CREATE TABLE pos_shifts (
  id uuid PRIMARY KEY,
  store_id int NOT NULL REFERENCES stores,
  opened_by uuid NOT NULL REFERENCES users,
  closed_by uuid REFERENCES users,
  opening_cash bigint NOT NULL CHECK (opening_cash BETWEEN 0 AND 1000000000),
  closing_cash_counted bigint CHECK (closing_cash_counted BETWEEN 0 AND 1000000000),
  expected_cash bigint CHECK (expected_cash >= 0),
  variance bigint,
  note text,
  opened_at timestamptz NOT NULL DEFAULT now(),
  closed_at timestamptz,
  CHECK ((closed_at IS NULL) = (closing_cash_counted IS NULL))
);
CREATE UNIQUE INDEX pos_open_shift ON pos_shifts(store_id) WHERE closed_at IS NULL;
CREATE INDEX pos_shift_history ON pos_shifts(store_id, opened_at DESC);

CREATE TABLE store_payouts (
  id uuid PRIMARY KEY,
  store_id int NOT NULL REFERENCES stores,
  requested_by uuid NOT NULL REFERENCES users,
  amount bigint NOT NULL CHECK (amount BETWEEN 1 AND 1000000000),
  destination text NOT NULL CHECK (char_length(destination) BETWEEN 4 AND 120),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX store_payout_history ON store_payouts(store_id, created_at DESC);
CREATE TRIGGER lock_payouts BEFORE UPDATE OR DELETE ON store_payouts FOR EACH ROW EXECUTE FUNCTION immutable();

CREATE TABLE audit_logs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid REFERENCES users,
  store_id int REFERENCES stores,
  action text NOT NULL,
  target text NOT NULL,
  detail text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX store_audit_idx ON audit_logs(store_id, id DESC);
CREATE TRIGGER lock_audit_logs BEFORE UPDATE OR DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION immutable();
