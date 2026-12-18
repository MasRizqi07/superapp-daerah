CREATE TABLE pilot_payments (
  order_id uuid REFERENCES orders,
  event text CHECK(event IN ('PAID','REFUNDED','SETTLED','DECLINED')),
  amount bigint NOT NULL CHECK(amount>0),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(order_id,event)
);
CREATE TRIGGER immutable_pilot_payments BEFORE UPDATE OR DELETE ON pilot_payments FOR EACH ROW EXECUTE FUNCTION immutable();

CREATE TABLE pilot_dispatch (
  order_id uuid PRIMARY KEY REFERENCES orders,
  carrier text NOT NULL CHECK(carrier IN ('LOCAL','NATIONAL','CARGO')),
  tracking uuid UNIQUE NOT NULL DEFAULT gen_random_uuid(),
  sent_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE regional_requests (
  id uuid PRIMARY KEY,
  requester uuid NOT NULL REFERENCES users,
  store_id int NOT NULL REFERENCES stores,
  service text NOT NULL CHECK(service IN ('JASTIP','BUMDES','PJP','CARGO','HARVEST','COURIER')),
  details text NOT NULL CHECK(char_length(details) BETWEEN 5 AND 240),
  state text NOT NULL DEFAULT 'OPEN' CHECK(state IN ('OPEN','ACCEPTED','DECLINED','CANCELLED','DONE')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX regional_buyer ON regional_requests(requester,created_at DESC);
CREATE INDEX regional_merchant ON regional_requests(store_id,created_at DESC);

CREATE VIEW pilot_reconciliation AS
WITH totals AS (
  SELECT o.id,o.store_id,o.status,o.total,
    coalesce(-sum(l.amount) FILTER(WHERE l.account='HELD'),0) held,
    coalesce(-sum(l.amount) FILTER(WHERE l.account='MERCHANT_SETTLED'),0) settled,
    coalesce(sum(l.amount) FILTER(WHERE l.account='PJP_SIMULATED'),0) received
  FROM orders o LEFT JOIN journal_entries j ON j.order_id=o.id
  LEFT JOIN ledger_lines l ON l.journal_id=j.id
  WHERE o.channel='ONLINE' GROUP BY o.id
)
SELECT t.*, (
  held<>CASE WHEN status IN ('PAID','DELIVERED','DISPUTED') THEN total ELSE 0 END
  OR settled<>CASE WHEN status='SETTLED' THEN total ELSE 0 END
  OR received<>held+settled
  OR EXISTS(SELECT 1 FROM pilot_payments p WHERE p.order_id=t.id AND
    (p.amount<>t.total OR (p.event<>'DECLINED' AND NOT EXISTS(
      SELECT 1 FROM journal_entries j WHERE j.order_id=t.id AND j.event=p.event))))
) mismatch FROM totals t;
