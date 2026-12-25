const snake = (key: string) => key.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

/**
 * The public format: snake_case like the dataset. Every amount appears twice, as
 * exact integer paise ("total_paise") and as rupees to read out ("total").
 */
export function toOutput(value: object): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).flatMap(([key, v]) => {
    if (key.endsWith("Paise") && typeof v === "number") return [[snake(key.slice(0, -5)), v / 100], [snake(key), v]];
    return [[snake(key), convert(v)]];
  }));
}

function convert(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(convert);
  return value !== null && typeof value === "object" ? toOutput(value) : value;
}
