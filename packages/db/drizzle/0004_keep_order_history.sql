-- Orders are kept: a user who has any can no longer be deleted, only closed.
ALTER TABLE "order" DROP CONSTRAINT "order_user_id_user_id_fk";
--> statement-breakpoint
ALTER TABLE "order" ADD CONSTRAINT "order_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
-- Hand-written from here on. Never regenerate this file.
-- PostgreSQL lets a login lock a row only if it may also update the table. This function
-- takes the locks as the owner, so the app's login needs no UPDATE on the catalogue.
-- It changes nothing, returns nothing, and locks only what is in the given cart.
CREATE FUNCTION lock_catalogue_for_cart(cart_to_order uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  PERFORM FROM public.restaurant r
    WHERE r.id = (SELECT c.restaurant_id FROM public.cart c WHERE c.id = cart_to_order)
    FOR SHARE;
  -- Always in the same order, so that two orders cannot wait for each other.
  PERFORM FROM public.dish d
    WHERE d.id IN (SELECT i.dish_id FROM public.cart_item i WHERE i.cart_id = cart_to_order)
    ORDER BY d.id FOR SHARE;
END $$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION lock_catalogue_for_cart(uuid) FROM PUBLIC;
