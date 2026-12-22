import { parseArgs } from "node:util";
import pg from "pg";

/** The host and database the driver will really use, whatever the variables are called. No credentials. */
export function describeTarget(connectionString: string): string {
  const { host, port, database } = new pg.Client({ connectionString });
  return `${host}${port === 5432 ? "" : `:${port}`}/${database}`;
}

/** Shows the target, then stops unless the command line names exactly that target. */
export function confirmTarget(connectionString: string, args = process.argv.slice(2)): void {
  const target = describeTarget(connectionString);
  console.log(`Target database: ${target}`);
  const { values } = parseArgs({ args, options: { target: { type: "string" } } });
  if (values.target !== target) {
    throw new Error(`Stopped before connecting. Check the target above, then run again with: --target ${target}`);
  }
}
