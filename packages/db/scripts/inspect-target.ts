// Read-only report on everything in the database we are about to use. Prints no credentials.
import pg from "pg";
import { requireDatabaseUrl } from "../src/client.ts";
import { describeTarget } from "./target.ts";

const ours = "nspname <> 'information_schema' and nspname !~ '^pg_'";
/** Objects an extension brought along are listed with the extension only. */
const notFromExtension = (catalogue: string, id: string) =>
  `not exists (select from pg_depend d where d.classid = '${catalogue}'::regclass and d.objid = ${id} and d.deptype = 'e')`;
const REPORT: [title: string, query: string][] = [
  ["Schemas and owners", `select nspname || ' (' || pg_get_userbyid(nspowner) || ')' from pg_namespace where ${ours} order by 1`],
  ["Tables, views, sequences", `select nspname || '.' || relname || ' [' || relkind::text || ']' from pg_class c join pg_namespace n on n.oid = relnamespace where ${ours} and relkind in ('r','p','v','m','S','f') and ${notFromExtension("pg_class", "c.oid")} order by 1`],
  ["Functions", `select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid = pronamespace where ${ours} and ${notFromExtension("pg_proc", "p.oid")} order by 1`],
  ["Types", `select nspname || '.' || typname from pg_type t join pg_namespace n on n.oid = typnamespace where ${ours} and typtype in ('e','d','r') and ${notFromExtension("pg_type", "t.oid")} order by 1`],
  ["Triggers", `select tgrelid::regclass || ': ' || tgname from pg_trigger where not tgisinternal order by 1`],
  ["Extensions", "select extname || ' ' || extversion from pg_extension order by 1"],
  ["Event triggers, publications, subscriptions", "select 'event trigger ' || evtname from pg_event_trigger union all select 'publication ' || pubname from pg_publication order by 1"],
  ["Large objects", "select count(*)::text from pg_largeobject_metadata having count(*) > 0"],
  ["Default privileges", "select pg_get_userbyid(defaclrole) || ' ' || coalesce(defaclnamespace::regnamespace::text, 'all schemas') || ' ' || defaclacl::text from pg_default_acl order by 1"],
  ["Logins", "select rolname || case when rolsuper then ' (superuser)' else '' end || coalesce(' ' || rolconfig::text, '') from pg_roles where rolcanlogin order by 1"],
  ["Connected as", "select current_user || ', superuser: ' || rolsuper || ', can create logins: ' || rolcreaterole from pg_roles where rolname = current_user"],
  ["Other databases", "select datname from pg_database where not datistemplate and datname <> current_database() order by 1"],
];

const connectionString = requireDatabaseUrl(true);
console.log(`Target database: ${describeTarget(connectionString)}`);
const client = new pg.Client({ connectionString });
await client.connect();
try {
  await client.query("begin transaction isolation level repeatable read read only");
  const info = await client.query(
    "select current_database() as database, split_part(version(), ' ', 2) as postgres, pg_size_pretty(pg_database_size(current_database())) as size, now()::text as checked_at",
  );
  console.log(info.rows[0]);
  for (const [title, text] of REPORT) {
    const { rows } = await client.query<string[]>({ text, rowMode: "array" });
    console.log(`${title}: ${rows.length === 0 ? "none" : `${rows.length}\n  ${rows.map((r) => r[0]).join("\n  ")}`}`);
  }
  const tables = await client.query<{ s: string; t: string }>(
    "select table_schema s, table_name t from information_schema.tables where table_type = 'BASE TABLE' and table_schema not in ('pg_catalog', 'information_schema') order by 1, 2",
  );
  if (tables.rows.length === 0) console.log("Rows: no user tables, so no data.");
  for (const { s, t } of tables.rows) {
    const { rows } = await client.query(`select count(*)::int as n from ${pg.escapeIdentifier(s)}.${pg.escapeIdentifier(t)}`);
    console.log(`Rows in ${s}.${t}: ${rows[0].n}`);
  }
  await client.query("rollback");
} finally {
  await client.end();
}
