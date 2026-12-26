-- Least-privilege login for the running API. Not a migration: run it once per
-- database, as the owner, after migrating (scripts/create-app-role.ts does so).
-- It needs the team's approval on Neon. Migrations and imports keep the owner.
-- A migration that adds a table must also add its grants here. Then run
-- scripts/grant-app-role.ts: repeating these statements is harmless.

GRANT USAGE ON SCHEMA public TO twiggy_app;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO twiggy_app;

-- Sign-in data that has to disappear when someone signs out or closes the account.
GRANT INSERT, UPDATE, DELETE ON session, account, verification TO twiggy_app;

-- Accounts and carts are never deleted, and an account's type cannot be changed.
GRANT INSERT ON "user", profile, access_token, cart TO twiggy_app;
GRANT UPDATE (name, email, email_verified, image, updated_at) ON "user" TO twiggy_app;
GRANT UPDATE (diet, allergens, city, address, lat, lng, default_budget_paise, updated_at) ON profile TO twiggy_app;
GRANT UPDATE (revoked_at) ON access_token TO twiggy_app;
GRANT UPDATE (restaurant_id, status, version, updated_at) ON cart TO twiggy_app;
GRANT INSERT, DELETE, UPDATE (quantity) ON cart_item TO twiggy_app;

-- An approved total, an order's contents and its history cannot be rewritten.
GRANT INSERT ON confirmation, "order", order_item TO twiggy_app;
GRANT UPDATE (approved_at, approved_via, high_value_approved_at, consumed_at) ON confirmation TO twiggy_app;
GRANT UPDATE (cancelled_at) ON "order" TO twiggy_app;

-- A group order can be closed and a choice changed, but nobody can take over a group.
GRANT INSERT ON group_order, group_member TO twiggy_app;
GRANT UPDATE (closed_at) ON group_order TO twiggy_app;
GRANT UPDATE (name) ON group_member TO twiggy_app;
GRANT INSERT, DELETE, UPDATE (quantity) ON group_pick TO twiggy_app;

-- Chat history and spending records can be added to, not rewritten.
GRANT INSERT ON conversation, chat_message, tool_execution, provider_usage TO twiggy_app;
GRANT UPDATE (status, result, finished_at) ON tool_execution TO twiggy_app;

-- The catalogue is read-only. placeOrder locks it through this function.
GRANT EXECUTE ON FUNCTION lock_catalogue_for_cart(uuid) TO twiggy_app;

-- Set here because Neon ignores these when the client sends them at connection
-- start (measured 23 Dec 2026). A lock wait must fail before the statement does.
ALTER ROLE twiggy_app SET lock_timeout = '3s';
ALTER ROLE twiggy_app SET statement_timeout = '5s';
ALTER ROLE twiggy_app SET idle_in_transaction_session_timeout = '10s';
