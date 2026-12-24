// Runs the competition's example requests through the chat agent with a REAL model.
// Costs money, so it stops at --max-usd. The database is in memory; Neon is never used.
//   pnpm eval:live -- --only 1        one request, to check a provider
//   pnpm eval:live -- --limit 40      all of them
import { parseArgs } from "node:util";
import { authenticate, createEvaluator, schema } from "@twiggy/db";
import { createDatasetDb, loadDataset, loadIntents } from "@twiggy/db/testing";
import { candidatesFromEnv } from "../src/agent/models.ts";
import { DEFAULT_CAPS } from "../src/agent/step.ts";
import { PROMPT_VERSION, runTurn, type TurnEvent } from "../src/agent/turn.ts";
import { grade } from "./grade.ts";

const { values } = parseArgs({
  args: process.argv.slice(2).filter((a) => a !== "--"),
  options: { only: { type: "string" }, limit: { type: "string", default: "25" }, provider: { type: "string" }, "max-usd": { type: "string", default: "0.50" } },
});
const maxUsd = Number(values["max-usd"]);
if (!(maxUsd > 0 && maxUsd <= 2)) throw new Error("--max-usd must be above 0 and at most 2");
const candidates = candidatesFromEnv(process.env).filter((c) => !values.provider || c.provider === values.provider);
if (candidates.length === 0) throw new Error("No AI provider is configured. Fill in .env first.");
console.log(`Models: ${candidates.map((c) => `${c.provider} ${c.modelId}`).join(", then ")}. Prompt ${PROMPT_VERSION}. Stops at $${maxUsd}.`);

const [test, data, intents] = [await createDatasetDb(), await loadDataset(), await loadIntents()];
const chosen = values.only ? intents.filter((i) => String(i.id) === values.only) : intents.slice(0, Number(values.limit));
const caps = { ...DEFAULT_CAPS, today: maxUsd * 1_000_000, userToday: maxUsd * 1_000_000 };
let passed = 0;
const times: number[] = [];
for (const intent of chosen) {
  const token = await createEvaluator(test.db, {
    diet: intent.profile.diet as never, allergens: intent.profile.allergens as never, city: intent.profile.city, budgetPaise: intent.profile.budget === undefined ? null : intent.profile.budget * 100,
  });
  const account = (await authenticate(test.db, token))!;
  const events: TurnEvent[] = [];
  const started = performance.now();
  await runTurn({
    context: { db: test.db, account, simulatorSpeed: 1 }, text: intent.text, candidates, caps, signal: new AbortController().signal,
    emit: (e) => events.push(e), onModelCall: (call) => { if (call.errorClass) console.log(`   ${call.provider}: ${call.errorClass}`); },
    onError: (error) => console.log("   error:", (error as Error).name),
  });
  times.push(performance.now() - started);
  const orders = (await test.db.select().from(schema.order)).filter((o) => o.userId === account.userId);
  const { problems, tools } = grade(intent, events, data, orders.length);
  if (problems.length === 0) passed++;
  console.log(`${problems.length === 0 ? "PASS" : "FAIL"} #${intent.id} ${(times.at(-1)! / 1_000).toFixed(1)}s "${intent.text}"\n   tools: ${tools.join(", ") || "none"}`);
  for (const problem of problems) console.log(`   problem: ${problem}`);
  for (const e of events) if (e.type === "text") console.log(`   answer: ${e.text.replace(/\s+/g, " ").slice(0, 400)}`);
}
const usage = await test.db.select().from(schema.providerUsage);
const sum = (pick: (u: (typeof usage)[number]) => number) => usage.reduce((total, u) => total + pick(u), 0);
times.sort((a, b) => a - b);
console.log(`\n${passed}/${chosen.length} passed. Median ${(times[Math.floor(times.length / 2)]! / 1_000).toFixed(1)}s, slowest ${(times.at(-1)! / 1_000).toFixed(1)}s.`);
for (const provider of new Set(usage.map((u) => u.provider))) {
  const mine = usage.filter((u) => u.provider === provider);
  console.log(`${provider}: ${mine.length} calls, ${mine.filter((u) => u.errorClass).length} failed`);
}
console.log(`${sum((u) => u.inputTokens)} tokens in, ${sum((u) => u.outputTokens)} out, $${(sum((u) => u.costMicroUsd) / 1_000_000).toFixed(4)}.`);
await test.close();
process.exit(passed === chosen.length ? 0 : 1);
