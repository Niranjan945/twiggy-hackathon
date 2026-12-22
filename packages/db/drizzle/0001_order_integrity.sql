-- Hand-written: Drizzle cannot describe triggers in schema.ts. See TD-33.
-- Foreign keys can prove that an order item was approved, but not that every
-- approved item is present, and they cannot freeze a row.

-- Compares an order with the snapshot in its confirmation: the full list of items
-- in both directions, the delivery address and the price breakdown.
-- An order that no longer exists is skipped, so deleting a user still works.
CREATE FUNCTION check_order_matches_snapshot() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  order_ids uuid[];
BEGIN
  IF TG_TABLE_NAME = 'order' THEN order_ids := ARRAY[NEW.id];
  ELSIF TG_OP = 'INSERT' THEN order_ids := ARRAY[NEW.order_id];
  ELSIF TG_OP = 'DELETE' THEN order_ids := ARRAY[OLD.order_id];
  ELSE order_ids := ARRAY[OLD.order_id, NEW.order_id];
  END IF;

  IF EXISTS (
    SELECT FROM "order" o
    JOIN confirmation c ON c.id = o.confirmation_id
    CROSS JOIN LATERAL (
      SELECT
        ARRAY(SELECT (i.dish_id, i.name, i.unit_price_paise, i.quantity::integer)::text
              FROM order_item i WHERE i.order_id = o.id ORDER BY 1) AS ordered,
        ARRAY(SELECT (s."dishId", s.name, s."unitPricePaise", s.quantity)::text
              FROM jsonb_to_recordset(c.items) AS s("dishId" text, name text, "unitPricePaise" integer, quantity integer) ORDER BY 1) AS approved
    ) item
    WHERE o.id = ANY (order_ids)
      AND (item.ordered <> item.approved
        OR o.breakdown <> c.breakdown
        OR o.delivery_address IS DISTINCT FROM c.delivery_address)
  ) THEN
    RAISE EXCEPTION 'order_matches_snapshot: the order differs from its approved confirmation'
      USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = 'order_matches_snapshot';
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
-- Deferred to commit, because an order exists briefly before its items do.
CREATE CONSTRAINT TRIGGER order_matches_snapshot AFTER INSERT OR UPDATE ON "order"
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_order_matches_snapshot();
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER order_item_matches_snapshot AFTER INSERT OR UPDATE OR DELETE ON order_item
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_order_matches_snapshot();
--> statement-breakpoint
CREATE FUNCTION reject_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '%: this change is not allowed', TG_NAME
    USING ERRCODE = 'integrity_constraint_violation', CONSTRAINT = TG_NAME;
END $$;
--> statement-breakpoint
-- Otherwise the snapshot and the order could be altered together.
CREATE TRIGGER confirmation_frozen_after_use BEFORE UPDATE ON confirmation
FOR EACH ROW WHEN (OLD.consumed_at IS NOT NULL) EXECUTE FUNCTION reject_change();
--> statement-breakpoint
-- TRUNCATE skips row triggers. This also covers TRUNCATE ... CASCADE on any parent table.
CREATE TRIGGER order_item_no_truncate BEFORE TRUNCATE ON order_item
FOR EACH STATEMENT EXECUTE FUNCTION reject_change();
