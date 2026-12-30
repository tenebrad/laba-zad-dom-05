"use client";

import Link from "next/link";
import { CARDS } from "@/lib/dashboard";
import CityIcon from "./CityIcon";
import LogoutButton from "./LogoutButton";
import { usePlaces } from "./PlacesProvider";
import ThemeSwitch from "./ThemeSwitch";

// Pierwszy ekran po zalogowaniu: czat z wylosowanymi miastami albo dashboard do planowania.
export default function Choice({ botName }: { botName: string }) {
  const places = usePlaces();
  return (
    <div className="card">
      <header>
        <h1>{botName}</h1>
        <div className="header-actions">
          <ThemeSwitch />
          <LogoutButton />
        </div>
      </header>

      <nav className="choices" aria-label="Jak chcesz jechać?">
        <Link className="choice" href="/czat">
          <div className="choice-picture">
            {places.map((place) => (
              <CityIcon key={place.id} id={place.id} />
            ))}
          </div>
          <h2>Jadę na chybił trafił</h2>
          <p>Dostajesz cztery wylosowane miasta. Klikasz jedno, a agent szuka lotu i układa cały wyjazd. Możesz też po prostu zapytać go na czacie.</p>
          <span className="choice-action">Pokaż miasta</span>
        </Link>
        <Link className="choice" href="/dashboard">
          <div className="choice-picture">
            {CARDS.map(({ id, title }) => (
              <span key={id}>{title}</span>
            ))}
          </div>
          <h2>Planuję wyjazd</h2>
          <p>Wpisujesz miasto i datę, a dashboard zbiera najważniejsze dane, hotele i restauracje. Możesz też porównać dwa miasta.</p>
          <span className="choice-action">Otwórz dashboard</span>
        </Link>
      </nav>
    </div>
  );
}
