import { conflict, LEAF, type Diet } from "./rules";
import { Food } from "./ui";

/** Food on a banana leaf. A dish that breaks the rules leaves it. */
export function Leaf({ diet, allergens }: { diet: Diet | undefined; allergens: string[] }) {
  return (
    <div className="leaf">
      <img src="/leaf.webp" alt="" className="blade" width={1200} height={660} fetchPriority="high" />
      <ul aria-label="Dishes on the leaf">
        {LEAF.map((dish, i) => {
          const why = conflict(dish, diet, allergens);
          return <li key={dish.name} className={`at${i} ${why ? "off" : ""}`}><Food name={dish.name} eager /><span>{dish.name}{why && <em>{why}</em>}</span></li>;
        })}
      </ul>
    </div>
  );
}
