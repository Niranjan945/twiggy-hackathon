import type { Suggestions } from "../api";
import { COVER } from "../dishes";
import { Food, rupees } from "../ui";

/** What fits now: the dish this person orders most, the weather and the hour. */
export function Moment({ now, busy, onAdd, onCuisine }: { now: Suggestions; busy: boolean; onAdd: (dishId: string, name: string) => void; onCuisine: (cuisine: string) => void }) {
  const { usual, ideas, weather } = now;
  if (!usual && ideas.length === 0) return null;
  return (
    <section className="moment" aria-label="Ideas for now">
      <ul>
        {usual && <li><Food name={usual.name} small /><span>Your usual from {usual.restaurant}?</span><button disabled={busy} onClick={() => onAdd(usual.dish_id, usual.name)}>Add {usual.name}, {rupees(usual.price)}</button></li>}
        {ideas.map(({ reason, cuisine }) => <li key={cuisine}><Food name={COVER[cuisine] ?? ""} small /><span>{reason}</span><button onClick={() => onCuisine(cuisine)}>See {cuisine}</button></li>)}
      </ul>
      {weather && <a className="small" href="https://open-meteo.com/" target="_blank" rel="noreferrer">Weather data by Open-Meteo.com</a>}
    </section>
  );
}
