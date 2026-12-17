CREATE TABLE product_photos(
 product_id integer PRIMARY KEY REFERENCES products,
 version uuid UNIQUE NOT NULL DEFAULT gen_random_uuid(),
 image bytea NOT NULL CHECK(octet_length(image)<=2097152)
);
CREATE TABLE review_files(
 review_id bigint PRIMARY KEY REFERENCES store_reviews,
 image bytea NOT NULL CHECK(octet_length(image)<=2097152)
);
