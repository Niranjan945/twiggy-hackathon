-- Removes exactly what migrations 0000 to 0005 and app-role.sql created, by name.
-- There is no CASCADE: if anything else depends on one of these objects, PostgreSQL
-- refuses and nothing is changed. Run it with scripts/rollback.ts, which first checks
-- the target and the migration history, in one transaction.

-- Nobody may add a user or an order between the check and the removal.
LOCK TABLE "user", "order", chat_message, provider_usage IN ACCESS EXCLUSIVE MODE;
DO $$ BEGIN
  IF EXISTS (SELECT FROM "user") OR EXISTS (SELECT FROM "order") OR EXISTS (SELECT FROM provider_usage) THEN
    RAISE EXCEPTION 'Stopped: this database holds accounts, orders or spending records, which a rollback would destroy';
  END IF;
END $$;

DROP TABLE group_pick, group_member, group_order,
  provider_usage, tool_execution, chat_message, conversation,
  order_item, "order", confirmation, cart_item, cart, offer, fee_rule, dish, restaurant,
  access_token, profile, verification, account, session, "user";
DROP FUNCTION lock_catalogue_for_cart(uuid);
DROP FUNCTION check_order_matches_snapshot();
DROP FUNCTION reject_change();
DROP FUNCTION snapshot_is_priced(jsonb, integer);
DROP TYPE execution_status, account_kind, allergen, approval_method, cart_status, diet,
  fee_kind, offer_kind, offer_source, offer_status, pricing_mode, veg_type;
DROP TABLE drizzle.__drizzle_migrations;
DROP SCHEMA drizzle;

DO $$ BEGIN
  IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'twiggy_app') THEN
    REVOKE USAGE ON SCHEMA public FROM twiggy_app;
    -- Refused if the login owns or may use anything else, in any database.
    DROP ROLE twiggy_app;
  END IF;
END $$;
