CREATE TABLE provider_webhooks (
  provider text NOT NULL CHECK (provider IN ('DOKU', 'WHATSAPP', 'SHIPPING')),
  request_id text NOT NULL CHECK (char_length(request_id) BETWEEN 4 AND 128),
  order_id uuid REFERENCES orders,
  event text NOT NULL CHECK (char_length(event) BETWEEN 2 AND 64),
  payload_digest text NOT NULL CHECK (char_length(payload_digest) = 64),
  status text NOT NULL CHECK (status IN ('APPLIED', 'IGNORED', 'DUPLICATE')),
  received_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (provider, request_id)
);
CREATE INDEX provider_webhooks_order_idx ON provider_webhooks(order_id, received_at DESC);
CREATE TRIGGER immutable_provider_webhooks
  BEFORE UPDATE OR DELETE ON provider_webhooks
  FOR EACH ROW EXECUTE FUNCTION immutable();
CREATE INDEX audit_logs_recent_idx ON audit_logs(id DESC);
