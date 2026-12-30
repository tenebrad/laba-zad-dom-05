"use client";

import { Fragment, useRef, useState } from "react";
import Link from "next/link";
import { CARDS, type Card, type CardId, type DashboardLine, type Stays, type Summary } from "@/lib/dashboard";
import { PLACES } from "@/lib/miejsca";
import Formatted from "./Formatted";
import ThemeSwitch from "./ThemeSwitch";

type City = {
  miasto: string;
  kraj: string;
  karty: Partial<Record<CardId, Card>>; // brak wpisu = karta jeszcze się ładuje
  error?: string; // np. nie ma takiego miasta
};

type SummaryState = { status: "czeka" | "laduje" } | { status: "ok"; summary: Summary } | { status: "blad"; error: string; braki?: string[] };

type StaysState =
  | { status: "czeka" }
  | { status: "laduje"; miasto: string }
  | { status: "ok"; miasto: string; stays: Stays }
  | { status: "blad"; miasto: string };

type Query = { miasta: string[]; data: string };

const NO_CONNECTION = "Nie udało się połączyć z serwerem.";

function now(): string {
  return new Date().toLocaleString("pl-PL", { timeZone: "Europe/Warsaw", dateStyle: "short", timeStyle: "medium" });
}

// Karty, których serwer nie przysłał, np. po zerwaniu połączenia, dostają stan „Brak danych”.
function complete(city: City): City & { karty: Record<CardId, Card> } {
  const karty = { ...city.karty };
  for (const { id, source } of CARDS) {
    karty[id] ??= { id, stan: "brak", powod: NO_CONNECTION, chwilowy: true, zrodlo: source, pobrano: now() };
  }
  return { ...city, karty: karty as Record<CardId, Card> };
}

// Pobiera karty jednego miasta. Serwer wysyła je po kolei, po jednej w wierszu.
async function loadCity(miasto: string, data: string, signal: AbortSignal, onChange: (city: City) => void) {
  let city: City = { miasto, kraj: "", karty: {} };
  try {
    const response = await fetch("/api/dashboard", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ miasto, data }),
      signal,
    });
    if (!response.ok || !response.body) {
      const body = await response.json().catch(() => null);
      return { ...city, error: body?.error ?? NO_CONNECTION };
    }
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const lines = (buffer + value).split("\n");
      buffer = lines.pop() ?? "";
      for (const text of lines) {
        const line = JSON.parse(text) as DashboardLine;
        city =
          line.typ === "miejsce"
            ? { ...city, miasto: line.miasto, kraj: line.kraj }
            : { ...city, karty: { ...city.karty, [line.karta.id]: line.karta } };
        if (!signal.aborted) onChange(city);
      }
    }
  } catch {
    // Zerwane połączenie: zostają karty, które zdążyły dojść, a reszta pokaże „Brak danych”.
  }
  return complete(city);
}

async function postCards<T>(url: string, data: string, cities: City[], signal: AbortSignal) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      data,
      miasta: cities.map(({ miasto, kraj, karty }) => ({ miasto, kraj, karty: CARDS.map(({ id }) => karty[id]) })),
    }),
    signal,
  }).catch(() => null);
  const body = await response?.json().catch(() => null);
  return { ok: Boolean(response?.ok && body), body: body as (T & { error?: string }) | null };
}

function DataCard({ id, card }: { id: CardId; card?: Card }) {
  const { title, source } = CARDS.find((item) => item.id === id)!;
  const state = !card ? "laduje" : card.stan;
  return (
    <article className={`data-card ${state}`}>
      <div className="data-card-head">
        <h3>{title}</h3>
        <span className={`state ${state}`}>{{ laduje: "Ładuję…", ok: "OK", brak: "Brak danych" }[state]}</span>
      </div>
      {card?.stan === "ok" && (
        <>
          <p className={id === "wikipedia" ? "value text" : "value"}>{card.wartosc}</p>
          {card.szczegoly.length > 0 && (
            <ul>
              {card.szczegoly.map((detail) => (
                <li key={detail}>{detail}</li>
              ))}
            </ul>
          )}
          {card.link && (
            <a href={card.link} target="_blank" rel="noreferrer">
              Czytaj w Wikipedii
            </a>
          )}
        </>
      )}
      {card?.stan === "brak" && (
        <>
          <p className="value text">
            <strong>{card.chwilowy ? "Brak danych — spróbuj odświeżyć" : "Brak danych"}</strong>
          </p>
          <span>{card.powod.replace(" Spróbuj ponownie za chwilę.", "")}</span>
        </>
      )}
      <span className="small">
        Źródło: {card?.zrodlo ?? source}
        {card && (
          <>
            <br />
            {card.stan === "ok" ? "pobrano" : "próba"}: {card.pobrano}
          </>
        )}
      </span>
    </article>
  );
}

export default function Dashboard({ today }: { today: string }) {
  const [compare, setCompare] = useState(false);
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const [date, setDate] = useState(today);
  const [formError, setFormError] = useState("");
  const [query, setQuery] = useState<Query | null>(null);
  const [cities, setCities] = useState<City[]>([]);
  const [summary, setSummary] = useState<SummaryState>({ status: "czeka" });
  const [stays, setStays] = useState<StaysState>({ status: "czeka" });
  const [busy, setBusy] = useState(false);
  const running = useRef<AbortController | null>(null);
  // Znalezione hotele i restauracje. „Odśwież” ich nie szuka od nowa, bo każde wyszukiwanie kosztuje.
  const found = useRef(new Map<string, Stays>());

  // Hotele i restauracje: osobne, wolniejsze zapytanie z wyszukiwarką, więc nie wstrzymuje podsumowania.
  async function loadStays(city: City, data: string, signal: AbortSignal) {
    const { miasto } = city;
    const key = `${miasto}|${city.kraj}|${data}`;
    const known = found.current.get(key);
    if (known) {
      setStays({ status: "ok", miasto, stays: known });
      return;
    }
    setStays({ status: "laduje", miasto });
    const { ok, body } = await postCards<Stays>("/api/dashboard/miejsca", data, [city], signal);
    if (signal.aborted) return;
    if (ok && body) {
      found.current.set(key, body);
      setStays({ status: "ok", miasto, stays: body });
    } else {
      setStays({ status: "blad", miasto });
    }
  }

  async function load(next: Query) {
    // Nowe sprawdzenie przerywa poprzednie, żeby stare dane nie nadpisały nowych.
    running.current?.abort();
    const controller = new AbortController();
    running.current = controller;
    const { signal } = controller;

    setQuery(next);
    setBusy(true);
    setSummary({ status: "czeka" });
    setStays({ status: "czeka" });
    setCities(next.miasta.map((miasto) => ({ miasto, kraj: "", karty: {} })));

    const loaded = await Promise.all(
      next.miasta.map((miasto, index) =>
        loadCity(miasto, next.data, signal, (city) =>
          setCities((list) => list.map((item, place) => (place === index ? city : item))),
        ),
      ),
    );
    if (signal.aborted) return;
    setCities(loaded);
    setBusy(false);

    // Podsumowanie powstaje dopiero z gotowych kart, z tych samych danych, które widać na stronie.
    if (loaded.some((city) => city.error)) return;
    if (loaded.length === 2 && loaded[0].miasto === loaded[1].miasto) {
      setSummary({ status: "blad", error: "To dwa razy to samo miasto. Wpisz dwa różne, żeby je porównać." });
      return;
    }
    setSummary({ status: "laduje" });
    const hasData = (city: City) => Object.values(city.karty).some((card) => card.stan === "ok");
    if (loaded.length === 1 && hasData(loaded[0])) loadStays(loaded[0], next.data, signal);

    const { ok, body } = await postCards<Summary & { braki?: string[] }>(
      "/api/dashboard/podsumowanie",
      next.data,
      loaded,
      signal,
    );
    if (signal.aborted) return;
    setSummary(
      ok && body ? { status: "ok", summary: body } : { status: "blad", error: body?.error ?? NO_CONNECTION, braki: body?.braki },
    );
    // W porównaniu szukamy tylko dla miasta, które polecił agent.
    const chosen = loaded.length === 2 && ok ? loaded.find((city) => city.miasto === body?.polecane) : undefined;
    if (chosen) loadStays(chosen, next.data, signal);
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const miasta = (compare ? [first, second] : [first]).map((name) => name.trim());
    setFormError("");
    if (compare && miasta[0].toLowerCase() === miasta[1].toLowerCase()) {
      setFormError("Wpisz dwa różne miasta.");
      return;
    }
    load({ miasta, data: date });
  }

  const sideBySide = cities.length === 2;
  const failed = cities.filter((city) => city.error);
  const missing = (summary.status === "ok" ? summary.summary.braki : summary.status === "blad" ? summary.braki : null) ?? [];

  return (
    <div className="card dashboard">
      <header>
        <h1>
          <Link href="/">Dashboard podróży</Link>
        </h1>
        <div className="header-actions">
          <Link className="button-link" href="/czat">
            Wróć do czatu
          </Link>
          <ThemeSwitch />
        </div>
      </header>

      <div className="mode" role="group" aria-label="Tryb">
        <button type="button" aria-pressed={!compare} onClick={() => setCompare(false)}>
          Jedno miasto
        </button>
        <button type="button" aria-pressed={compare} onClick={() => setCompare(true)}>
          Porównaj
        </button>
      </div>

      <form className="trip-form" onSubmit={submit}>
        <label>
          {compare ? "Pierwsze miasto" : "Dokąd jedziesz?"}
          <input
            value={first}
            onChange={(event) => setFirst(event.target.value)}
            placeholder="np. Rzym"
            list="miasta"
            minLength={2}
            maxLength={80}
            required
          />
        </label>
        {compare && (
          <label>
            Drugie miasto
            <input
              value={second}
              onChange={(event) => setSecond(event.target.value)}
              placeholder="np. Lizbona"
              list="miasta"
              minLength={2}
              maxLength={80}
              required
            />
          </label>
        )}
        <label>
          Kiedy?
          <input type="date" value={date} min={today} onChange={(event) => setDate(event.target.value)} required />
        </label>
        <button type="submit" className="primary" disabled={busy}>
          {busy ? "Sprawdzam…" : "Sprawdź"}
        </button>
        <datalist id="miasta">
          {PLACES.map(({ id, city }) => (
            <option key={id} value={city} />
          ))}
        </datalist>
      </form>
      {formError && (
        <p className="error" role="alert">
          {formError}
        </p>
      )}

      {query && (
        <section className="results" aria-label="Wyniki">
          <div className="results-head">
            <h2>
              {sideBySide ? "Porównanie" : [cities[0].miasto, cities[0].kraj].filter(Boolean).join(", ")}
              {", "}
              {new Date(`${query.data}T00:00:00Z`).toLocaleDateString("pl-PL", { timeZone: "UTC", dateStyle: "long" })}
            </h2>
            <button type="button" onClick={() => load(query)} disabled={busy}>
              Odśwież
            </button>
          </div>

          {failed.map((city) => (
            <p key={city.miasto} className="error" role="alert">
              {city.error}
            </p>
          ))}

          {failed.length === 0 && (
            <div className={sideBySide ? "data-cards compare" : "data-cards"} aria-busy={busy}>
              {sideBySide &&
                cities.map((city, index) => (
                  <p key={index} className="city-name">
                    {[city.miasto, city.kraj].filter(Boolean).join(", ")}
                  </p>
                ))}
              {CARDS.map(({ id }) => (
                <Fragment key={id}>
                  {cities.map((city, index) => (
                    <DataCard key={index} id={id} card={city.karty[id]} />
                  ))}
                </Fragment>
              ))}
            </div>
          )}

          {summary.status !== "czeka" && (
            <section className="summary" aria-live="polite">
              <h2>{sideBySide ? "Co poleca agent" : "Podsumowanie agenta"}</h2>
              {summary.status === "laduje" && <p>Czytam karty…</p>}
              {missing.length > 0 && <p>Zabrakło danych ze źródeł: {missing.join(", ")}.</p>}
              {summary.status === "blad" && <p>{summary.error}</p>}
              {summary.status === "ok" && (
                <>
                  {summary.summary.polecane && (
                    <p>
                      <strong>Polecam: {summary.summary.polecane}</strong>
                    </p>
                  )}
                  <p>{summary.summary.tekst}</p>
                </>
              )}
              {stays.status === "laduje" && <p>Szukam hoteli i restauracji: {stays.miasto}…</p>}
              {stays.status === "blad" && <p>Hotele i restauracje: Brak danych — spróbuj odświeżyć.</p>}
              {stays.status === "ok" && (
                <div className="stays">
                  <Formatted text={stays.stays.tekst} />
                  <p>Przed rezerwacją sprawdź ceny i wolne miejsca.</p>
                  <p className="stays-sources">
                    Źródła:{" "}
                    {stays.stays.zrodla.map(({ url, tytul }, index) => (
                      <Fragment key={url}>
                        {index > 0 && ", "}
                        <a href={url} target="_blank" rel="noreferrer">
                          {tytul}
                        </a>
                      </Fragment>
                    ))}
                    . Pobrano: {stays.stays.pobrano}
                  </p>
                </div>
              )}
            </section>
          )}
        </section>
      )}
    </div>
  );
}
