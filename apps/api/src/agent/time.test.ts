import { expect, it } from "vitest";
import { inIndia } from "./time.ts";
import { outbound } from "./privacy.ts";

const web: string = "../../../web/app/time.ts";

it.each([
  ["2026-12-25T18:57:00.000Z", "26 Dec 2026, 12:27 am IST"], // What Genie showed as 18:57.
  ["2026-12-25T18:29:59.999Z", "25 Dec 2026, 11:59 pm IST"],
  ["2026-12-25T18:30:00.000Z", "26 Dec 2026, 12:00 am IST"],
  ["2026-12-31T18:30:00.000Z", "1 Jan 2027, 12:00 am IST"],
  ["2028-02-28T19:00:00.000Z", "29 Feb 2028, 12:30 am IST"],
  ["2026-06-15T06:30:00.000Z", "15 Jun 2026, 12:00 pm IST"],
  ["2026-12-26T00:00:00+05:30", "26 Dec 2026, 12:00 am IST"],
  // India kept its clocks an hour ahead in 1943, so adding 5:30 would be wrong here.
  ["1943-06-15T00:00:00.000Z", "15 Jun 1943, 6:30 am IST"],
])("shows %s as %s, in the chat and on the website", async (utc, expected) => {
  const { indiaClock, indiaDayAndClock } = await import(web) as { indiaClock: (t: string) => string; indiaDayAndClock: (t: string) => string };
  expect(inIndia(utc)).toBe(expected);
  expect(indiaClock(utc)).toBe(expected.split(", ")[1]);
  expect(indiaDayAndClock(utc)).toBe(expected.replace(/ \d{4},/, ","));
});

it("does not depend on the time zone of the computer", () => {
  const before = process.env.TZ;
  try {
    for (const zone of ["UTC", "America/Los_Angeles", "Asia/Tokyo"]) { process.env.TZ = zone; expect(inIndia("2026-12-25T18:57:00.000Z")).toBe("26 Dec 2026, 12:27 am IST"); }
  } finally { if (before === undefined) delete process.env.TZ; else process.env.TZ = before; }
});

it("gives the model India time and keeps UTC in the stored result", () => {
  const result = (toolName: string, value: object) => ({ role: "tool" as const, content: [{ type: "tool-result" as const, toolCallId: toolName, toolName, output: { type: "json" as const, value: value as never } }] });
  const messages = [result("preview_order", { expires_at: "2026-12-25T18:57:00.000Z" }), result("track_order", { placed_at: "2026-12-25T18:47:00.000Z" })];
  const before = structuredClone(messages);
  const sent = JSON.stringify(outbound({ address: null, city: "Pune" }, { instructions: "", messages }));
  expect(sent).toContain('"expires_at":"26 Dec 2026, 12:27 am IST"');
  expect(sent).toContain('"placed_at":"26 Dec 2026, 12:17 am IST"');
  expect(sent).not.toMatch(/18:[45]7|Z"/);
  expect(messages).toEqual(before);
});
