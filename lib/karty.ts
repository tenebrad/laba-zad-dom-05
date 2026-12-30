import { CARDS, type Card, type CardId } from "@/lib/dashboard";
import { PLACES } from "@/lib/miejsca";
import { fetchJson, pobierzHaslo, pobierzKurs, pobierzPogode, pobierzSwieta, pobrano, sprawdzCzas, znajdzMiejsce } from "@/lib/narzedzia";
import { currencyOf } from "@/lib/waluty-krajow";

// ============================================================
// KARTY DASHBOARDU.
// Dane pochodzą z tych samych funkcji, z których korzystają narzędzia agenta (lib/narzedzia.ts).
// Każda karta pobiera się osobno: awaria jednego źródła nie psuje pozostałych.
// ============================================================

export type Destination = { miasto: string; kraj?: string; nazwaKraju: string; strefa?: string };

type Failure = { blad: string; chwilowy: boolean; pobrano: string; zrodlo?: string };

const number = (value: number, digits = 1) => value.toLocaleString("pl-PL", { maximumFractionDigits: digits });

const longDate = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString("pl-PL", { timeZone: "UTC", day: "numeric", month: "long", year: "numeric" });

const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

function missing(id: CardId, { blad, chwilowy, pobrano, ...failure }: Failure): Card {
  const zrodlo = failure.zrodlo ?? CARDS.find((card) => card.id === id)!.source;
  return { id, stan: "brak", powod: blad, chwilowy, zrodlo, pobrano };
}

function countryName(code: string): string {
  return new Intl.DisplayNames(["pl"], { type: "region" }).of(code) ?? code;
}

// Ustala kraj i strefę czasową. null = takiego miasta nie ma.
export async function findDestination(miasto: string, signal: AbortSignal): Promise<Destination | null> {
  const { odpowiada, place } = await znajdzMiejsce(miasto, undefined, signal);
  if (place) {
    const kraj = place.country_code;
    return { miasto: place.name, kraj, nazwaKraju: kraj ? countryName(kraj) : "", strefa: place.timezone };
  }
  if (odpowiada) return null;
  // Wyszukiwarka miast Open-Meteo nie działa. Szukamy kraju gdzie indziej, żeby pozostałe karty mogły działać.
  const known = PLACES.find((item) => item.city.toLowerCase() === miasto.toLowerCase());
  if (known) {
    return { miasto: known.city, kraj: known.country, nazwaKraju: countryName(known.country), strefa: known.timezone };
  }
  const kraj = await backupCountry(miasto, signal);
  return kraj ? { miasto, kraj, nazwaKraju: countryName(kraj), strefa: onlyTimeZone(kraj) } : { miasto, nazwaKraju: "" };
}

// Zapasowa wyszukiwarka: Nominatim (dane OpenStreetMap). Pytamy ją tylko podczas awarii Open-Meteo.
async function backupCountry(miasto: string, signal: AbortSignal): Promise<string | undefined> {
  const query = new URLSearchParams({
    city: miasto,
    featureType: "city",
    format: "jsonv2",
    addressdetails: "1",
    "accept-language": "pl",
    limit: "1",
  });
  const result = await fetchJson<{ address?: { country_code?: string } }[]>(
    `https://nominatim.openstreetmap.org/search?${query}`,
    signal,
  );
  return result.data?.[0]?.address?.country_code?.toUpperCase();
}

// Strefa kraju, ale tylko gdy jest jedna. Przy kilku (np. USA) nie zgadujemy.
function onlyTimeZone(country: string): string | undefined {
  const locale = new Intl.Locale(`und-${country}`) as Intl.Locale & { getTimeZones?: () => string[] | undefined };
  const zones = locale.getTimeZones?.() ?? [];
  return zones.length === 1 ? zones[0] : undefined;
}

const unknownCountry = (): Failure => ({
  blad: "Nie udało się ustalić, w jakim kraju jest to miasto.",
  chwilowy: true,
  zrodlo: "wyszukiwarka miast", // to ona zawiodła, a nie źródło karty
  pobrano: pobrano(),
});

async function weatherCard({ miasto, kraj }: Destination, data: string, signal: AbortSignal): Promise<Card> {
  const result = await pobierzPogode({ miasto, kraj, dzien: data, liczbaDni: 1 }, signal);
  if ("blad" in result) return missing("pogoda", result);
  if (!("dzien" in result) || result.temperaturaMinC == null || result.temperaturaMaxC == null) {
    return missing("pogoda", { blad: `Nie ma jeszcze prognozy na ${longDate(data)}.`, chwilowy: false, pobrano: result.pobrano });
  }
  const details = [`${result.opis}, ${longDate(result.dzien)}`];
  if (result.szansaOpadowProcent != null) details.push(`szansa opadów: ${result.szansaOpadowProcent}%`);
  if (result.opadyMm != null) details.push(`opady: ${number(result.opadyMm)} mm`);
  if (result.wiatrMaxKmh != null) details.push(`wiatr do ${number(result.wiatrMaxKmh, 0)} km/h`);
  return {
    id: "pogoda",
    stan: "ok",
    wartosc: `od ${number(result.temperaturaMinC)} do ${number(result.temperaturaMaxC)}°C`,
    szczegoly: details,
    zrodlo: result.zrodlo,
    pobrano: result.pobrano,
  };
}

async function currencyCard({ kraj, nazwaKraju }: Destination, signal: AbortSignal): Promise<Card> {
  if (!kraj) return missing("waluty", unknownCountry());
  const currency = currencyOf(kraj);
  if (!currency) {
    return missing("waluty", { blad: `Nie wiem, jaką walutą płaci się w kraju: ${nazwaKraju}.`, chwilowy: false, pobrano: pobrano() });
  }
  if (currency === "PLN") {
    return {
      id: "waluty",
      stan: "ok",
      wartosc: "złoty (PLN)",
      szczegoly: ["To wyjazd w Polsce, nie musisz wymieniać pieniędzy."],
      zrodlo: "lista walut w aplikacji",
      pobrano: pobrano(),
    };
  }
  const result = await pobierzKurs({ waluta: currency, kwota: 100, kierunek: "na_zlote" }, signal);
  if ("blad" in result) return missing("waluty", result);
  return {
    id: "waluty",
    stan: "ok",
    wartosc: `1 ${currency} = ${number(result.kursWZlotych, 4)} zł`,
    szczegoly: [result.nazwa, `100 ${currency} = ${number(result.wynik, 2)} zł`, `kurs z dnia ${longDate(result.dataKursu)}`],
    zrodlo: result.zrodlo,
    pobrano: result.pobrano,
  };
}

const HOLIDAYS_SHOWN = 3;

// Najbliższe dni wolne, licząc od daty wyjazdu. Pod koniec roku zaglądamy też do następnego.
async function holidaysCard({ kraj }: Destination, data: string, signal: AbortSignal): Promise<Card> {
  if (!kraj) return missing("swieta", unknownCountry());
  const year = Number(data.slice(0, 4));
  const first = await pobierzSwieta({ kraj, rok: year }, signal);
  if ("blad" in first) return missing("swieta", first);
  let upcoming = first.dniWolne.filter((day) => day.data >= data);
  let fetched = first.pobrano;
  if (upcoming.length < HOLIDAYS_SHOWN) {
    const next = await pobierzSwieta({ kraj, rok: year + 1 }, signal);
    // Bez następnego roku lista byłaby niepełna, a „najbliższe święto” mogłoby być nieprawdą.
    if ("blad" in next) return missing("swieta", next);
    upcoming = [...upcoming, ...next.dniWolne];
    fetched = next.pobrano;
  }
  const [nearest] = upcoming;
  if (!nearest) return missing("swieta", { blad: "Nie mam listy najbliższych świąt.", chwilowy: false, pobrano: fetched });
  const days = daysBetween(data, nearest.data);
  const when = days === 0 ? "w dniu wyjazdu" : days === 1 ? "dzień po dacie wyjazdu" : `${days} dni po dacie wyjazdu`;
  return {
    id: "swieta",
    stan: "ok",
    wartosc: longDate(nearest.data),
    szczegoly: upcoming
      .slice(0, HOLIDAYS_SHOWN)
      .map((day, index) => `${index === 0 ? `${day.dzienTygodnia}, ${when}` : longDate(day.data)}: ${day.nazwa}${day.nazwa === day.nazwaAngielska ? "" : ` (${day.nazwaAngielska})`}${day.calyKraj ? "" : ", tylko w części kraju"}`),
    zrodlo: first.zrodlo,
    pobrano: fetched,
  };
}

const ABBREVIATIONS =
  /(^|[\s(])(wł|ang|fr|hiszp|kat|niem|jap|tur|gr|łac|czes|węg|duń|isl|port|nider|hol|arab|ros|ok|pow|m|r|w|np|tj|tzw|im|św|ur|zm|tys|godz|ul|gw|por|zob)\.\s*$/i;

// Dwa pierwsze zdania. Kropka po skrócie (np. „wł.”) albo w nawiasie nie kończy zdania.
export function firstSentences(text: string, count = 2): string {
  const sentences: string[] = [];
  let current = "";
  for (const { segment } of new Intl.Segmenter("pl", { granularity: "sentence" }).segment(text)) {
    current += segment;
    const openBracket = current.split("(").length > current.split(")").length;
    if (openBracket || ABBREVIATIONS.test(current)) continue;
    sentences.push(current.trim());
    current = "";
    if (sentences.length === count) return sentences.join(" ");
  }
  return [...sentences, current.trim()].filter(Boolean).join(" ");
}

async function wikipediaCard({ miasto, nazwaKraju }: Destination, signal: AbortSignal): Promise<Card> {
  let result = await pobierzHaslo({ haslo: miasto }, signal);
  // Hasło ma kilka znaczeń — dopisujemy kraj, żeby trafić na miasto.
  if ("uwaga" in result && nazwaKraju) result = await pobierzHaslo({ haslo: `${miasto} miasto ${nazwaKraju}` }, signal);
  if ("blad" in result) return missing("wikipedia", result);
  if ("uwaga" in result) {
    return missing("wikipedia", { blad: `Hasło „${miasto}” ma kilka znaczeń.`, chwilowy: false, pobrano: result.pobrano });
  }
  return {
    id: "wikipedia",
    stan: "ok",
    wartosc: firstSentences(result.streszczenie),
    szczegoly: [],
    link: result.link,
    zrodlo: result.zrodlo,
    pobrano: result.pobrano,
  };
}

function offsetMinutes(timeZone: string, now: Date): number {
  const name = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "longOffset" })
    .formatToParts(now)
    .find((part) => part.type === "timeZoneName")?.value;
  const match = name?.match(/([+-])(\d{2}):(\d{2})/);
  return match ? (match[1] === "-" ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3])) : 0;
}

async function timeCard({ strefa }: Destination): Promise<Card> {
  if (!strefa) {
    return missing("czas", {
      blad: "Nie udało się ustalić strefy czasowej tego miasta.",
      chwilowy: true,
      zrodlo: "wyszukiwarka miast",
      pobrano: pobrano(),
    });
  }
  const result = await sprawdzCzas({ strefa });
  if ("blad" in result) return missing("czas", result);
  const now = new Date();
  const minutes = offsetMinutes(strefa, now) - offsetMinutes("Europe/Warsaw", now);
  const size = `${Math.floor(Math.abs(minutes) / 60)} godz.${minutes % 60 ? ` ${Math.abs(minutes % 60)} min` : ""}`;
  return {
    id: "czas",
    stan: "ok",
    wartosc: `godz. ${result.godzina}`,
    szczegoly: [
      `${result.dzienTygodnia}, ${result.data}`,
      minutes === 0 ? "ta sama godzina co w Polsce" : `${size} ${minutes > 0 ? "do przodu" : "do tyłu"} względem Polski`,
    ],
    zrodlo: `zegar serwera, strefa ${strefa}`,
    pobrano: result.pobrano,
  };
}

// Pięć niezależnych pobrań. Nawet nieprzewidziany błąd zamienia się w kartę „Brak danych”.
export function loadCards(place: Destination, data: string, signal: AbortSignal): Promise<Card>[] {
  const jobs: Record<CardId, () => Promise<Card>> = {
    pogoda: () => weatherCard(place, data, signal),
    waluty: () => currencyCard(place, signal),
    swieta: () => holidaysCard(place, data, signal),
    wikipedia: () => wikipediaCard(place, signal),
    czas: () => timeCard(place),
  };
  return CARDS.map(({ id }) =>
    jobs[id]().catch(() => missing(id, { blad: "Źródło zwróciło dane, których nie rozumiem.", chwilowy: true, pobrano: pobrano() })),
  );
}
