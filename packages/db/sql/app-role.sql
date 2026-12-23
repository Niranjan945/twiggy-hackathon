-- Least-privilege login for the running API. Not a migration: run it once per
-- database, as the owner, after migrating. It needs the team's approval on Neon.
-- First create the login with its own password:
--   CREATE ROLE twiggy_app LOGIN PASSWORD '...';
-- Then point DATABASE_URL (pooled) at it. Migrations and imports keep the owner.
-- A migration that adds a table must also add its grants here.

GRANT USAGE ON SCHEMA public TO twiggy_app;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO twiggy_app;
GRANT INSERT, UPDATE, DELETE ON "user", session, account, verification, profile, access_token, cart, cart_item TO twiggy_app;

-- An approved total, an order's contents and its history cannot be rewritten.
GRANT INSERT ON confirmation, "order", order_item TO twiggy_app;
GRANT UPDATE (approved_at, approved_via, high_value_approved_at, consumed_at) ON confirmation TO twiggy_app;
GRANT UPDATE (cancelled_at) ON "order" TO twiggy_app;

-- Chat history and spending records can be added to, not rewritten.
GRANT INSERT ON conversation, chat_message, tool_execution, provider_usage TO twiggy_app;
GRANT UPDATE (status, result, finished_at) ON tool_execution TO twiggy_app;

-- placeOrder locks these rows with FOR SHARE, which PostgreSQL allows only with
-- UPDATE on at least one column. Prices and opening status stay read-only.
GRANT UPDATE (id) ON restaurant, dish TO twiggy_app;

-- Set here because Neon ignores these when the client sends them at connection
-- start (measured 23 Dec 2026). A lock wait must fail before the statement does.
ALTER ROLE twiggy_app SET lock_timeout = '3s';
ALTER ROLE twiggy_app SET statement_timeout = '5s';
ALTER ROLE twiggy_app SET idle_in_transaction_session_timeout = '10s';
