-- This function is hand-written: Drizzle generates only the constraints below it.
-- True when the snapshot has items, each is valid and listed once, and price times
-- quantity adds up to the subtotal. Never NULL, because a check passes on NULL.
CREATE FUNCTION snapshot_is_priced(items jsonb, subtotal integer) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT coalesce(
    bool_and(coalesce(line.dish IS NOT NULL AND line.name IS NOT NULL AND line.price >= 1 AND line.quantity BETWEEN 1 AND 50, false))
      AND count(DISTINCT line.dish) = count(*)
      AND sum(line.price * line.quantity) = subtotal,
    false)
  FROM (
    SELECT item->>'dishId' AS dish, item->>'name' AS name,
      (item->>'unitPricePaise')::bigint AS price, (item->>'quantity')::integer AS quantity
    FROM jsonb_array_elements(items) AS item
  ) AS line
$$;
--> statement-breakpoint
ALTER TABLE "confirmation" ADD CONSTRAINT "confirmation_items_priced" CHECK (snapshot_is_priced("confirmation"."items", "confirmation"."subtotal_paise"));--> statement-breakpoint
ALTER TABLE "order" ADD CONSTRAINT "order_travel_minutes" CHECK ("order"."travel_minutes" between 0 and 1440);