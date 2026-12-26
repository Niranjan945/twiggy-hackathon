import { openCuisines, usualDish, type Account, type Db } from "@twiggy/db";

/** What fits this moment: the clock in India, and the weather in the person's city if we know it (TD-68). */
export type Weather = { temperature: number; rain: boolean };
export type WeatherFor = (city: string) => Promise<Weather | null>;

/** City centres. Only these go to the weather service, never anything about a person. */
const CENTRES: Record<string, [number, number]> = {
  Bengaluru: [12.97, 77.59], Chennai: [13.08, 80.27], Delhi: [28.61, 77.21], Hyderabad: [17.39, 78.49], Mumbai: [19.08, 72.88], Pune: [18.52, 73.86],
};
const KEEP_MS = 20 * 60_000;
/** After a failure, so that a broken service does not slow down every request. */
const RETRY_MS = 2 * 60_000;
const TIMEOUT_MS = 1_500;

/** Open-Meteo: free without a key for non-commercial use, and the page must name it (docs/developer-guide.md). */
export function openMeteo(send: typeof fetch = fetch, now: () => number = Date.now): WeatherFor {
  const known = new Map<string, { until: number; weather: Promise<Weather | null> }>();
  const ask = async ([latitude, longitude]: [number, number]): Promise<Weather | null> => {
    try {
      const response = await send(`https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&current=temperature_2m,precipitation,weather_code`, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!response.ok) return null;
      const { current } = await response.json() as { current?: { temperature_2m?: unknown; precipitation?: unknown; weather_code?: unknown } };
      const { temperature_2m: temperature, precipitation, weather_code: code } = current ?? {};
      if (typeof temperature !== "number" || typeof code !== "number") return null;
      // WMO codes: 51 to 67 are drizzle and rain, 80 to 82 showers, 95 and above thunderstorms.
      return { temperature: Math.round(temperature), rain: (typeof precipitation === "number" && precipitation > 0) || (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95 };
    } catch { return null; }
  };
  return async (city) => {
    const centre = CENTRES[city];
    if (!centre) return null;
    const saved = known.get(city);
    if (saved && saved.until > now()) return saved.weather;
    const entry = { until: now() + KEEP_MS, weather: ask(centre) };
    known.set(city, entry);
    if (await entry.weather === null) entry.until = now() + RETRY_MS;
    return entry.weather;
  };
}

type Part = { from: number; name: string; cuisines: string[]; line: string };
/** The hour in India from which each part of the day counts. */
const DAY: Part[] = [
  { from: 23, name: "late night", cuisines: ["Desserts", "Street Food"], line: "Something for a late night" },
  { from: 19, name: "dinner time", cuisines: ["North Indian", "Biryani"], line: "Dinner time" },
  { from: 16, name: "evening snack time", cuisines: ["Street Food", "Chinese"], line: "Time for an evening snack" },
  { from: 11, name: "lunch time", cuisines: ["Biryani", "North Indian"], line: "Lunch time" },
  { from: 5, name: "breakfast time", cuisines: ["South Indian", "Healthy"], line: "Good morning" },
  { from: 0, name: "late night", cuisines: ["Desserts", "Street Food"], line: "Something for a late night" },
];
const partOf = (at: Date) => {
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", hourCycle: "h23" }).format(at));
  return DAY.find((part) => hour >= part.from)!;
};

const HOT = 33, COOL = 18;
type Idea = { reason: string; cuisine: string };

/** At most one idea for the weather and one for the time, and only cuisines that this person can order now. */
export function ideasFor(part: Part, city: string, weather: Weather | null, available: string[]): Idea[] {
  const first = (cuisines: string[], taken?: string) => cuisines.find((c) => available.includes(c) && c !== taken);
  const outside = !weather ? null
    : weather.rain ? { reason: `It’s raining in ${city}`, cuisines: ["Street Food", "Chinese"] }
    : weather.temperature >= HOT ? { reason: `${weather.temperature}° in ${city}, so keep it light`, cuisines: ["Healthy", "Desserts"] }
    : weather.temperature <= COOL ? { reason: `A cool ${weather.temperature}° in ${city}`, cuisines: ["Biryani", "North Indian"] } : null;
  const now = outside && first(outside.cuisines);
  const later = first(part.cuisines, now ?? undefined);
  return [...(outside && now ? [{ reason: outside.reason, cuisine: now }] : []), ...(later ? [{ reason: part.line, cuisine: later }] : [])];
}

export type Moment = Awaited<ReturnType<typeof momentFor>>;

export async function momentFor(db: Db, account: Account, weatherFor: WeatherFor, at = new Date()) {
  const part = partOf(at);
  const [weather, cuisines, usual] = await Promise.all([weatherFor(account.city), openCuisines(db, account), usualDish(db, account)]);
  return { partOfDay: part.name, weather, usual, ideas: ideasFor(part, account.city, weather, cuisines.map((c) => c.cuisine)) };
}
