import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { parseDataset } from "../src/dataset.ts";

const dir = new URL("../../../DataSet/twiggy_genie_v1/", import.meta.url);
const read = async (url: URL): Promise<unknown> => JSON.parse(await readFile(url, "utf8"));

/** The dataset is private, so a fresh clone does not have it. */
export const datasetAvailable = existsSync(new URL("restaurants.json", dir));

export const loadDataset = async () =>
  parseDataset(await read(new URL("restaurants.json", dir)), await read(new URL("dishes.json", dir)));

export const loadInjectedRestaurantIds = async () => {
  const rows = await read(new URL("../../../data/evaluation/prompt-injections.json", import.meta.url));
  return (rows as { restaurantId: string }[]).map((r) => r.restaurantId);
};

export type Intent = { id: number; profile: { diet: string; allergens: string[]; city: string; budget?: number }; text: string; expect: Record<string, unknown> };
export const loadIntents = async () => await read(new URL("intents.json", dir)) as Intent[];
