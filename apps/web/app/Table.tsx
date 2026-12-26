import { conflict, TABLE, type Diet } from "./rules";
import { Food } from "./ui";

/** Eight dishes on a table. The ones that break the rules lose their colour and say why. */
export function Table({ diet, allergens }: { diet: Diet | undefined; allergens: string[] }) {
  const left = TABLE.filter((d) => !conflict(d, diet, allergens)).length;
  return (
    <div className="side">
      <h2 aria-live="polite">{left === TABLE.length ? "Everything is on the table" : left === 0 ? "Nothing here fits" : `${left} of these ${TABLE.length} fit you`}</h2>
      <ul>{TABLE.map((dish) => {
        const why = conflict(dish, diet, allergens);
        return <li key={dish.name} className={why ? "off" : ""}><Food name={dish.name} /><span>{dish.name}{why && <em>{why}</em>}</span></li>;
      })}</ul>
    </div>
  );
}
