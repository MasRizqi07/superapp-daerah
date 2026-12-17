ALTER TABLE users ADD COLUMN display_name text;
ALTER TABLE sessions ADD COLUMN verified boolean NOT NULL DEFAULT false;
CREATE TABLE passkeys (
 id text PRIMARY KEY, user_id uuid UNIQUE NOT NULL REFERENCES users,
 public_key bytea NOT NULL, counter bigint NOT NULL CHECK(counter>=0)
);
CREATE TABLE challenges (
 token_hash text PRIMARY KEY REFERENCES sessions ON DELETE CASCADE,
 purpose text NOT NULL, challenge text NOT NULL, expires_at timestamptz NOT NULL
);
CREATE TABLE operators(user_id uuid PRIMARY KEY REFERENCES passkeys(user_id), granted_at timestamptz DEFAULT now());
CREATE TABLE store_reviews (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, store_id int NOT NULL REFERENCES stores,
 actor uuid NOT NULL REFERENCES users, state text NOT NULL CHECK(state IN ('PENDING','APPROVED','REVISION')),
 note text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX recent_review ON store_reviews(store_id,id DESC);
CREATE INDEX store_owner ON memberships(store_id) WHERE role='OWNER';
CREATE INDEX session_expiry ON sessions(expires_at);
