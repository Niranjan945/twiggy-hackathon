import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Cart, Dish, Kitchen, Menu, SearchResult, Suggestions } from "../api";
import { COVER, picture } from "../dishes";
import { Moment } from "./Moment";
import { Bold, Food, plain, rupees, Spice, VegMark } from "../ui";

export type Filters = { query: string; cuisine: string; spice: "" | "mild" | "hot"; sort: "best" | "price" | "fastest" };
export const NO_FILTERS: Filters = { query: "", cuisine: "", spice: "", sort: "best" };
export type View = { kind: "results"; by: "you" | "genie"; results: SearchResult } | { kind: "menu"; menu: Menu } | { kind: "refused" };
type Choose = (dish: Pick<Dish, "dish_id" | "name">, quantity: number) => void;

export function FoodPanel({ view, filters, cuisines, loading, cart, busy, said, city, now, onGroup, onFilter, onMenu, onBack, onChoose, onRetry }: {
  view: View | null; filters: Filters; cuisines: { cuisine: string; restaurants: number }[]; loading: boolean; cart: Cart | null; busy: boolean; said: string | null; city: string; now: Suggestions | null; onGroup: (restaurantId: string) => void;
  onFilter: (filters: Filters) => void; onMenu: (id: string) => void; onBack: () => void; onChoose: Choose; onRetry: () => void;
}) {
  const top = useRef<HTMLElement>(null);
  useEffect(() => { top.current?.scrollTo({ top: 0 }); }, [view]);
  const card = (dish: Dish) => <DishCard key={dish.dish_id} dish={dish} quantity={cart?.items.find((i) => i.dish_id === dish.dish_id)?.quantity ?? 0} busy={busy} onChoose={onChoose} />;

  if (view?.kind === "menu") {
    const { menu } = view;
    const best = [...menu.dishes].sort((a, b) => b.rating - a.rating);
    return (
      <section className="kitchen" ref={top} aria-label="Menu" aria-busy={loading}>
        <button className="back" onClick={onBack}>← Back to restaurants</button>
        <header className="banner"><Food name={best[0]?.name ?? COVER[menu.cuisine] ?? ""} /><div><h1>{menu.name}</h1><p><Rating value={menu.rating} />{menu.cuisine} · {menu.dishes.length} {menu.dishes.length === 1 ? "dish" : "dishes"} for you</p>
          {menu.hidden_for_diet_or_allergens > 0 && <p className="note">{menu.hidden_for_diet_or_allergens} more {menu.hidden_for_diet_or_allergens === 1 ? "is" : "are"} left out because of your diet or allergens.</p>}
          {!menu.is_open && <p className="note stop">Closed right now, so it can’t take orders.</p>}
          {menu.is_open && menu.delivers_to_you && <button className="button quiet" disabled={busy} onClick={() => onGroup(menu.restaurant_id)}>Order with friends</button>}</div>
        </header>
        {menu.dishes.length > 0 ? <ul className="dishes">{best.map(card)}</ul> : <Empty title="Nothing here fits your rules">Every dish on this menu conflicts with your diet or allergens.</Empty>}
      </section>
    );
  }
  const results = view?.kind === "results" ? view.results : undefined;
  const refused = view?.kind === "refused";
  // Someone looking around chooses a restaurant first. Someone who searched wants to see the dishes.
  const browsing = view?.kind === "results" && view.by === "you" && !filters.query && !filters.spice;
  const chosen = <K extends keyof Filters>(key: K, value: Filters[K]) => onFilter({ ...filters, [key]: value });
  return (
    <section className="kitchen" ref={top} aria-label="Food" aria-busy={loading}>
      {said && view?.kind === "results" && view.by === "genie" && <p className="said"><strong>Genie</strong> <Bold text={said} /></p>}
      {now && view?.kind === "results" && view.by === "you" && !filters.query && !filters.cuisine && <Moment now={now} busy={busy} onAdd={(dish_id, name) => onChoose({ dish_id, name }, 1)} onCuisine={(cuisine) => onFilter({ ...NO_FILTERS, cuisine })} />}
      <ul className="rail" aria-label="Cuisines">
        {cuisines.map(({ cuisine, restaurants }) => <li key={cuisine}><button aria-pressed={filters.cuisine === cuisine} title={`${restaurants} open`} onClick={() => onFilter({ ...filters, query: "", cuisine: filters.cuisine === cuisine ? "" : cuisine })}><Food name={COVER[cuisine] ?? ""} small />{cuisine}</button></li>)}
      </ul>
      <div className="bar">
        <h1>{view?.kind === "results" && view.by === "genie" ? "Genie’s picks" : filters.cuisine || (filters.query ? `“${filters.query}”` : `Best in ${city}`)}</h1>
        {view?.kind === "results" && view.by === "genie" ? <button className="link" onClick={() => onFilter(NO_FILTERS)}>See all food</button> : <>
        <label>Spice<select value={filters.spice} onChange={(e) => chosen("spice", e.target.value as Filters["spice"])}><option value="">Any</option><option value="mild">Mild</option><option value="hot">Spicy</option></select></label>
        <label>Sort<select value={filters.sort} onChange={(e) => chosen("sort", e.target.value as Filters["sort"])}><option value="best">Top rated</option><option value="price">Lowest price</option><option value="fastest">Fastest</option></select></label></>}
      </div>
      {!results && loading && <div className="dishes ghost" aria-hidden="true">{[1, 2, 3, 4, 5, 6].map((n) => <i key={n} />)}</div>}
      {refused && !loading && <Empty title="Save this allergen first">Genie only checks allergens in your saved rules. Add it with the button at the top of the page, then search again.<button className="button" onClick={() => onFilter(NO_FILTERS)}>Clear search</button></Empty>}
      {!results && !refused && !loading && <Empty title="The menu didn’t load"><button className="button" onClick={onRetry}>Try again</button></Empty>}
      {results && !results.exact_match && <p className="note">
        {results.closed_matches.length > 0 ? `${results.closed_matches.slice(0, 3).join(", ")} ${results.closed_matches.length === 1 ? "matches but is" : "match but are"} closed right now.` : "Nothing matches that exactly within your rules."}
        {results.restaurants.length > 0 && " These come close."}
      </p>}
      {results?.restaurants.length === 0 && <Empty title="No dishes to show">{results.available_cuisines.length > 0 ? "Try a cuisine above, or clear the search." : "Nothing open near you fits your rules. A higher budget or fewer limits may help."}
        {(filters.query || filters.cuisine || filters.spice || view?.kind === "results" && view.by === "genie") && <button className="button" onClick={() => onFilter(NO_FILTERS)}>Clear search</button>}</Empty>}
      {results && browsing ? <div className="kitchens">{covers(results.restaurants).map(({ kitchen: r, dish }) => (
        <article key={r.restaurant_id} className="kitchen-card">
          <div className="photo"><Food name={dish?.name ?? COVER[r.cuisine] ?? ""} />{dish && <span>{dish.name} · {rupees(dish.price)}</span>}</div>
          <header><h2>{r.name}</h2><Rating value={r.rating} /><p>{r.cuisine}{dish?.delivery_minutes ? ` · ${dish.delivery_minutes} min` : ""}<br />{r.matching_dishes} {r.matching_dishes === 1 ? "dish" : "dishes"} for you</p><button onClick={() => onMenu(r.restaurant_id)} aria-label={`Full menu of ${r.name}`} /></header>
        </article>))}</div>
        : results?.restaurants.map((r) => (
        <article key={r.restaurant_id}>
          <header><h2>{r.name}</h2><p><Rating value={r.rating} />{r.cuisine}</p><button onClick={() => onMenu(r.restaurant_id)} aria-label={`Full menu of ${r.name}`}>Full menu</button></header>
          <ul className="dishes">{r.dishes.map(card)}</ul>
        </article>
      ))}
      {results && results.restaurants.length > 0 && <p className="note">Photos show the kind of dish, not this restaurant’s own plate. <a href="/credits" target="_blank">Photo credits</a></p>}
    </section>
  );
}

const Rating = ({ value }: { value: number }) => <b className="rating"><span aria-hidden="true">★</span> <span className="hidden">Rated </span>{value}</b>;

/** One dish for the photo of each restaurant, a different kind of dish on every card as far as possible. */
function covers(kitchens: Kitchen[]): { kitchen: Kitchen; dish: Dish | undefined }[] {
  const used = new Set<string>();
  return kitchens.map((kitchen) => {
    const shown = kitchen.dishes.filter((d) => picture(d.name));
    const dish = shown.find((d) => !used.has(picture(d.name)!)) ?? shown[0];
    if (dish) used.add(picture(dish.name)!);
    return { kitchen, dish };
  });
}

/** Stands in the page header, next to the logo. */
export function Search({ value, onSearch }: { value: string; onSearch: (query: string) => void }) {
  const [query, setQuery] = useState(value);
  useEffect(() => { setQuery(value); }, [value]);
  return (
    <form className="search" role="search" onSubmit={(e) => { e.preventDefault(); onSearch(query.trim()); }}>
      <input type="search" aria-label="Search dishes and restaurants" placeholder="Search a dish or restaurant" value={query} maxLength={100} onChange={(e) => setQuery(e.target.value)} />
      <button>Search</button>
    </form>
  );
}

const Empty = ({ title, children }: { title: string; children: ReactNode }) => <div className="nothing"><h2>{title}</h2><div>{children}</div></div>;

export function DishCard({ dish, quantity, busy, onChoose }: { dish: Dish; quantity: number; busy: boolean; onChoose: Choose }) {
  return (
    <li className="dish" data-dish={dish.dish_id}>
      <div className="served"><Food name={dish.name} /></div>
      <h3><VegMark type={dish.veg_type} />{dish.name}</h3>
      <p className="facts"><Rating value={dish.rating} /><span>{dish.delivery_minutes ? `${dish.delivery_minutes} min` : `${dish.prep_minutes} min to cook`}</span><Spice level={dish.spice_level} /></p>
      <p className="has">{dish.listed_allergens.length > 0 ? `Contains ${dish.listed_allergens.map(plain).join(", ")}` : "No allergens listed"}</p>
      <div className="buy"><strong>{rupees(dish.price)}</strong>{quantity > 0 ? <Quantity name={dish.name} value={quantity} busy={busy} onChange={(n) => onChoose(dish, n)} />
        : <button className="add" disabled={busy} onClick={() => onChoose(dish, 1)} aria-label={`Add ${dish.name}, ${rupees(dish.price)}`}>Add</button>}</div>
    </li>
  );
}

export function Quantity({ name, value, busy, onChange }: { name: string; value: number; busy: boolean; onChange: (value: number) => void }) {
  return (
    <span className="quantity" role="group" aria-label={`Quantity of ${name}`}>
      <button disabled={busy} aria-label={value === 1 ? `Remove ${name}` : `One less ${name}`} onClick={() => onChange(value - 1)}>−</button><b>{value}</b>
      <button disabled={busy || value >= 50} aria-label={`One more ${name}`} onClick={() => onChange(value + 1)}>+</button>
    </span>
  );
}
