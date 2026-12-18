-- Older orders have no record of the lead time shown at checkout.
ALTER TABLE order_items ADD COLUMN preorder_days int CHECK (preorder_days BETWEEN 0 AND 30);
