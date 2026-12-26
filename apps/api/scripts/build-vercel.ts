// Bundles the API into one Vercel function in Singapore, beside the database (Build Output API, version 3).
//   pnpm --filter @twiggy/api build:vercel
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const output = at(".vercel/output");
const func = `${output}/functions/index.func`;
rmSync(output, { recursive: true, force: true });
mkdirSync(func, { recursive: true });

await build({ entryPoints: [at("src/vercel.ts")], outfile: `${func}/index.js`, bundle: true, platform: "node", target: "node22", format: "cjs", external: ["pg-native"], logLevel: "warning" });
const write = (path: string, value: object) => writeFileSync(path, JSON.stringify(value, null, 2));
write(`${func}/package.json`, { type: "commonjs" });
// A chat turn ends after 90 seconds.
write(`${func}/.vc-config.json`, { runtime: "nodejs22.x", handler: "index.js", launcherType: "Nodejs", shouldAddHelpers: false, supportsResponseStreaming: true, regions: ["sin1"], maxDuration: 120 });
write(`${output}/config.json`, { version: 3, routes: [{ src: "/.*", dest: "/index" }] });
console.log("Built .vercel/output");
