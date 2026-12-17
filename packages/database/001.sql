CREATE TABLE stores(id integer PRIMARY KEY, name text NOT NULL, district text NOT NULL);
CREATE TABLE products(
 id integer PRIMARY KEY, store_id integer NOT NULL REFERENCES stores, name text NOT NULL,
 category text NOT NULL, unit text NOT NULL, price bigint NOT NULL CHECK(price BETWEEN 1 AND 100000000),
 bulk_min int CHECK(bulk_min>1), bulk_price bigint CHECK(bulk_price BETWEEN 1 AND price),
 CHECK ((bulk_min IS NULL)=(bulk_price IS NULL))
);
CREATE TABLE inventory(
 product_id int PRIMARY KEY REFERENCES products,
 on_hand int NOT NULL CHECK(on_hand>=0),
 reserved int NOT NULL DEFAULT 0 CHECK(reserved>=0),
 allocated int NOT NULL DEFAULT 0 CHECK(allocated>=0),
 CHECK(on_hand>=reserved+allocated)
);
CREATE TABLE orders(
 id uuid PRIMARY KEY, store_id int NOT NULL REFERENCES stores,
 fingerprint text NOT NULL, channel text NOT NULL CHECK(channel IN ('POS','ONLINE')),
 total bigint NOT NULL CHECK(total>0),
 status text NOT NULL CHECK(status IN ('PENDING','PAID','DELIVERED','DISPUTED','REFUNDED','EXPIRED','CANCELLED','SETTLED','CASH')),
 expires_at timestamptz, delivered_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX expiry ON orders(expires_at) WHERE status='PENDING';
CREATE INDEX store_history ON orders(store_id,created_at DESC);
CREATE TABLE order_items(
 order_id uuid REFERENCES orders, product_id int REFERENCES products,
 name text NOT NULL, quantity int NOT NULL CHECK(quantity>0), unit_price bigint NOT NULL CHECK(unit_price>0),
 PRIMARY KEY(order_id,product_id)
);
CREATE TABLE movements(
 order_id uuid REFERENCES orders, product_id int REFERENCES inventory, event text,
 physical int NOT NULL, reserved int NOT NULL, allocated int NOT NULL, created_at timestamptz DEFAULT now(),
 PRIMARY KEY(order_id,product_id,event)
);
CREATE TABLE journal_entries(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 order_id uuid NOT NULL REFERENCES orders, event text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(order_id,event)
);
CREATE TABLE ledger_lines(
 journal_id bigint REFERENCES journal_entries, account text, amount bigint NOT NULL CHECK(amount<>0),
 PRIMARY KEY(journal_id,account)
);
CREATE FUNCTION balanced() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE jid bigint;
BEGIN
 IF TG_TABLE_NAME='journal_entries' THEN jid:=NEW.id; ELSE jid:=NEW.journal_id; END IF;
 IF (SELECT coalesce(sum(amount),1) FROM ledger_lines WHERE journal_id=jid)<>0 THEN
 RAISE EXCEPTION 'Unbalanced entry'; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER check_journal AFTER INSERT ON journal_entries DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION balanced();
CREATE CONSTRAINT TRIGGER check_lines AFTER INSERT ON ledger_lines DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION balanced();
CREATE FUNCTION immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Append only'; END $$;
CREATE TRIGGER lock_lines BEFORE UPDATE OR DELETE ON ledger_lines FOR EACH ROW EXECUTE FUNCTION immutable();
CREATE TRIGGER lock_entries BEFORE UPDATE OR DELETE ON journal_entries FOR EACH ROW EXECUTE FUNCTION immutable();
CREATE TABLE outbox(
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, order_id uuid NOT NULL REFERENCES orders,
 event text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), processed_at timestamptz, UNIQUE(order_id,event)
);
CREATE INDEX pending_events ON outbox(id) WHERE processed_at IS NULL;
CREATE TABLE inbox(event_id bigint PRIMARY KEY REFERENCES outbox, store_id int NOT NULL REFERENCES stores, message text NOT NULL);
INSERT INTO stores VALUES (1,'Kebun Ijen','Licin'),(2,'Dapur Laras','Rogojampi'),(3,'Rumah Osing','Glagah');
INSERT INTO products VALUES
 (1,1,'Kopi Arabika Ijen','Minuman','200 g',68000,10,59000),
 (2,2,'Keripik Pisang Agung','Camilan','150 g',19500,10,17000),
 (3,1,'Madu Hutan Ijen','Hasil bumi','350 ml',85000,6,79000),
 (4,3,'Beras Merah Organik','Hasil bumi','1 kg',32000,10,28500),
 (5,2,'Sale Pisang Gulung','Camilan','250 g',23000,10,20500),
 (6,3,'Teh Daun Kelor','Minuman','80 g',28000,10,24000),
 (7,1,'Gula Aren Semut','Hasil bumi','250 g',26000,10,22000),
 (8,2,'Kacang Oven Bawang','Camilan','180 g',24000,10,20000);
INSERT INTO inventory(product_id,on_hand) SELECT id,30+id*2 FROM products;

