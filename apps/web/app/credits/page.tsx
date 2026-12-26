import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "../ui";
import { PHOTOS } from "./photos";
import "./credits.css";

export const metadata: Metadata = { title: "Photo credits, Twiggy Genie" };

export default function Credits() {
  return (
    <div className="credits">
      <header><Link href="/" aria-label="Twiggy Genie, home"><Logo /></Link><Link className="link" href="/order">Order food</Link></header>
      <main>
        <h1>Photo credits</h1>
        <p>Thank you to these photographers. We cropped each photo and adjusted its light and colour. Photos under a “BY-SA” licence stay under that licence. A photo shows the kind of dish, not a restaurant’s own plate.</p>
        <ul>{PHOTOS.map(([file, title, by, licence, terms, source]) => (
          <li key={file}><img src={`/food/small/${file}.webp`} alt="" width={176} height={176} loading="lazy" /><p><a href={source}>{title}</a><br />{by}<br />{terms ? <a href={terms}>{licence}</a> : licence}</p></li>
        ))}</ul>
        <p>The biryani on the first page, its ingredients and the paneer biryani photo are our own 3D models, made in Blender. Weather comes from <a href="https://open-meteo.com/">Open-Meteo.com</a>. The typefaces are Rozha One and Mukta.</p>
      </main>
    </div>
  );
}
