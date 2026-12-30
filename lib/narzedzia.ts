import { tool } from "ai";
import { z } from "zod";

// ============================================================
// NARZĘDZIA Z DANYMI: pogoda, waluty, święta, Wikipedia,
// a do tego kalkulator, czas i notatki.
// Do wspólnej listy agenta trafiają w lib/tools.ts.
// Funkcji pobierz… i sprawdzCzas używa też dashboard (lib/karty.ts).
// Każde zwraca tylko potrzebne pola i godzinę pobrania,
// a gdy coś się nie uda — pole „blad” z komunikatem po polsku.
// ============================================================

const TIMEOUT_MS = 8000;

export function pobrano(): string {
  return new Date().toLocaleString("pl-PL", { timeZone: "Europe/Warsaw", dateStyle: "short", timeStyle: "medium" });
}

function blad(komunikat: string) {
  return { blad: komunikat, chwilowy: false, pobrano: pobrano() };
}

// Źródło nie odpowiedziało. Ponowna próba może pomóc.
function niedostepne(komunikat: string) {
  return { blad: `${komunikat} Spróbuj ponownie za chwilę.`, chwilowy: true, pobrano: pobrano() };
}

type ApiResult<T> = { status: number; data: T | null };

// Pobiera JSON. Status 0 oznacza, że serwis nie odpowiedział na czas albo nie ma połączenia.
export async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<ApiResult<T>> {
  const timeout = AbortSignal.timeout(TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      cache: "no-store",
      headers: { Accept: "application/json", "User-Agent": "nextjs-chat-app" },
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    if (!response.ok) return { status: response.status, data: null };
    const text = await response.text();
    return { status: response.status, data: text ? (JSON.parse(text) as T) : null };
  } catch {
    return { status: 0, data: null };
  }
}

function isRealDate(value: string): boolean {
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

function addDays(value: string, days: number): string {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

// --- 1. pogoda (Open-Meteo) ---

const WEATHER: Record<number, string> = {
  0: "bezchmurnie",
  1: "prawie bezchmurnie",
  2: "częściowe zachmurzenie",
  3: "pochmurno",
  45: "mgła",
  48: "mgła osadzająca szadź",
  51: "lekka mżawka",
  53: "mżawka",
  55: "gęsta mżawka",
  56: "lekka marznąca mżawka",
  57: "marznąca mżawka",
  61: "lekki deszcz",
  63: "deszcz",
  65: "silny deszcz",
  66: "lekki marznący deszcz",
  67: "marznący deszcz",
  71: "lekki śnieg",
  73: "śnieg",
  75: "silny śnieg",
  77: "ziarna śniegu",
  80: "przelotny lekki deszcz",
  81: "przelotny deszcz",
  82: "gwałtowna ulewa",
  85: "przelotny śnieg",
  86: "silny przelotny śnieg",
  95: "burza",
  96: "burza z gradem",
  99: "silna burza z gradem",
};

type Place = {
  name: string;
  latitude: number;
  longitude: number;
  country_code?: string;
  country?: string;
  admin1?: string;
  timezone?: string;
};

// Zamienia nazwę miasta na położenie, kraj i strefę czasową.
export async function znajdzMiejsce(miasto: string, kraj?: string, signal?: AbortSignal) {
  const search = new URLSearchParams({ name: miasto, count: "10", language: "pl", format: "json" });
  const places = await fetchJson<{ results?: Place[] }>(
    `https://geocoding-api.open-meteo.com/v1/search?${search}`,
    signal,
  );
  return {
    odpowiada: places.data !== null,
    place: places.data?.results?.find((item) => !kraj || item.country_code === kraj.toUpperCase()),
  };
}

type Forecast = {
  daily?: {
    time: string[];
    weather_code: (number | null)[];
    temperature_2m_max: (number | null)[];
    temperature_2m_min: (number | null)[];
    precipitation_sum: (number | null)[];
    precipitation_probability_max: (number | null)[];
    wind_speed_10m_max: (number | null)[];
  };
};

function dayForecast(daily: NonNullable<Forecast["daily"]>, index: number) {
  return {
    dzien: daily.time[index],
    dzienTygodnia: new Date(`${daily.time[index]}T00:00:00Z`).toLocaleDateString("pl-PL", {
      timeZone: "UTC",
      weekday: "long",
    }),
    opis: WEATHER[daily.weather_code[index] ?? -1] ?? "brak opisu",
    temperaturaMinC: daily.temperature_2m_min[index],
    temperaturaMaxC: daily.temperature_2m_max[index],
    opadyMm: daily.precipitation_sum[index],
    szansaOpadowProcent: daily.precipitation_probability_max[index],
    wiatrMaxKmh: daily.wind_speed_10m_max[index],
  };
}

export async function pobierzPogode(
  { miasto, kraj, dzien, liczbaDni }: { miasto: string; kraj?: string; dzien?: string; liczbaDni: number },
  abortSignal?: AbortSignal,
) {
  if (dzien && !isRealDate(dzien)) return blad(`Nie ma takiej daty: ${dzien}.`);

  const { odpowiada, place } = await znajdzMiejsce(miasto, kraj, abortSignal);
  if (!odpowiada) return niedostepne("Serwis pogodowy nie odpowiada.");
  if (!place) return blad(`Nie znalazłem miasta „${miasto}”${kraj ? ` w kraju ${kraj.toUpperCase()}` : ""}.`);

  const query = new URLSearchParams({
    latitude: String(place.latitude),
    longitude: String(place.longitude),
    daily:
      "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max",
    timezone: "auto",
    ...(dzien ? { start_date: dzien, end_date: addDays(dzien, liczbaDni - 1) } : { forecast_days: String(liczbaDni) }),
  });
  const forecast = await fetchJson<Forecast>(`https://api.open-meteo.com/v1/forecast?${query}`, abortSignal);
  if (forecast.status === 400) {
    return blad(`Nie ma prognozy na ${liczbaDni > 1 ? `${liczbaDni} dni od ${dzien}` : dzien}. Prognoza sięga około 2 tygodni naprzód.`);
  }
  const daily = forecast.data?.daily;
  if (!daily) return niedostepne("Serwis pogodowy nie odpowiada.");
  if (daily.temperature_2m_max[0] == null) return blad(`Nie ma jeszcze prognozy na ${daily.time[0]}.`);

  return {
    miasto: place.name,
    region: place.admin1,
    kraj: place.country,
    // Jeden dzień zwracamy wprost, kilka dni — jako listę.
    ...(liczbaDni === 1 ? dayForecast(daily, 0) : { prognoza: daily.time.map((_, index) => dayForecast(daily, index)) }),
    zrodlo: "Open-Meteo",
    pobrano: pobrano(),
  };
}

export const pogoda = tool({
  description:
    "Prognoza pogody dla jednego miasta: na jeden dzień albo na kilka kolejnych dni, najwyżej 7 (od dziś do około 2 tygodni naprzód). " +
    "Użyj zawsze, gdy ktoś pyta o pogodę, temperaturę, deszcz, śnieg albo co spakować na konkretny termin. " +
    "Gdy dzień jest podany względnie („jutro”, „w sobotę”), najpierw ustal datę narzędziem czas.",
  inputSchema: z.object({
    miasto: z.string().trim().min(2).max(80).describe("Nazwa miasta w mianowniku, np. „Rzym”"),
    kraj: z
      .string()
      .regex(/^[A-Za-z]{2}$/)
      .optional()
      .describe("Dwuliterowy kod kraju, np. IT. Podaj, gdy miast o tej nazwie jest więcej"),
    dzien: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .optional()
      .describe("Data RRRR-MM-DD, pierwszy dzień prognozy. Pomiń, gdy chodzi o dziś"),
    liczbaDni: z
      .number()
      .int()
      .min(1)
      .max(7)
      .default(1)
      .describe("Ile kolejnych dni, od 1 do 7. Podaj 7, gdy chodzi o cały tydzień"),
  }),
  execute: (input, { abortSignal }) => pobierzPogode(input, abortSignal),
});

// --- 2. waluty (NBP) ---

type NbpRate = { currency: string; code: string; rates: { effectiveDate: string; mid: number }[] };

function money(value: number): number {
  return Number(value.toFixed(Math.abs(value) < 1 ? 4 : 2));
}

export async function pobierzKurs(
  { waluta, kwota, kierunek }: { waluta: string; kwota: number; kierunek: "na_zlote" | "ze_zlotych" },
  abortSignal?: AbortSignal,
) {
  const code = waluta.toUpperCase();
  if (code === "PLN") return blad("Złoty jest walutą, na którą przeliczam. Podaj kod innej waluty, np. EUR.");

  // Tabela A to popularne waluty (kurs codziennie), tabela B to pozostałe (kurs raz w tygodniu).
  for (const table of ["a", "b"]) {
    const result = await fetchJson<NbpRate>(
      `https://api.nbp.pl/api/exchangerates/rates/${table}/${code}/?format=json`,
      abortSignal,
    );
    if (result.status === 404) continue;
    const rate = result.data?.rates[0];
    if (!result.data || !rate) return niedostepne("Serwis NBP nie odpowiada.");
    const toZloty = kierunek === "na_zlote";
    return {
      waluta: code,
      nazwa: result.data.currency,
      kursWZlotych: rate.mid,
      dataKursu: rate.effectiveDate,
      kwota,
      walutaKwoty: toZloty ? code : "PLN",
      wynik: money(toZloty ? kwota * rate.mid : kwota / rate.mid),
      walutaWyniku: toZloty ? "PLN" : code,
      zrodlo: "NBP, kurs średni",
      pobrano: pobrano(),
    };
  }
  return blad(`NBP nie podaje kursu waluty „${code}”. Sprawdź trzyliterowy kod, np. EUR.`);
}

export const waluty = tool({
  description:
    "Średni kurs waluty wobec złotego z Narodowego Banku Polskiego i przeliczenie kwoty. " +
    "Użyj, gdy ktoś pyta o kurs, chce przeliczyć ceny za granicą na złotówki albo złotówki na obcą walutę. " +
    "To kurs średni NBP — w kantorze i przy płatności kartą będzie trochę inny.",
  inputSchema: z.object({
    waluta: z.string().regex(/^[A-Za-z]{3}$/).describe("Trzyliterowy kod waluty, np. EUR, USD, JPY"),
    kwota: z.number().positive().max(1_000_000_000).default(1).describe("Kwota do przeliczenia"),
    kierunek: z
      .enum(["na_zlote", "ze_zlotych"])
      .default("na_zlote")
      .describe("na_zlote: kwota jest w obcej walucie; ze_zlotych: kwota jest w złotych"),
  }),
  execute: (input, { abortSignal }) => pobierzKurs(input, abortSignal),
});

// --- 3. święta (Nager.Date) ---

type Holiday = { date: string; localName: string; name: string; global: boolean; types: string[] };

export async function pobierzSwieta(
  { kraj, rok }: { kraj: string; rok: number },
  abortSignal?: AbortSignal,
) {
  const code = kraj.toUpperCase();
  const result = await fetchJson<Holiday[]>(`https://date.nager.at/api/v3/PublicHolidays/${rok}/${code}`, abortSignal);
  if (result.status === 404 || result.status === 204) return blad(`Nie mam listy świąt dla kraju „${code}”.`);
  if (result.status === 400) return blad(`Nie mam listy świąt dla roku ${rok}.`);
  if (!result.data) return niedostepne("Serwis z listą świąt nie odpowiada.");
  const weekday = new Intl.DateTimeFormat("pl-PL", { weekday: "long", timeZone: "UTC" });
  return {
    kraj: code,
    rok,
    dniWolne: result.data
      .filter((day) => day.types.includes("Public"))
      .map((day) => ({
        data: day.date,
        dzienTygodnia: weekday.format(new Date(`${day.date}T00:00:00Z`)),
        nazwa: day.localName,
        nazwaAngielska: day.name,
        calyKraj: day.global,
      })),
    zrodlo: "Nager.Date",
    pobrano: pobrano(),
  };
}

export const swieta = tool({
  description:
    "Dni wolne od pracy (święta państwowe) w podanym kraju i roku. " +
    "Użyj, gdy ktoś pyta o święta, długie weekendy albo czy w dniu wyjazdu sklepy i muzea mogą być zamknięte.",
  inputSchema: z.object({
    kraj: z.string().regex(/^[A-Za-z]{2}$/).describe("Dwuliterowy kod kraju, np. PL, IT, JP, US, FR"),
    rok: z.number().int().min(1975).max(2075).describe("Rok, np. 2027"),
  }),
  execute: (input, { abortSignal }) => pobierzSwieta(input, abortSignal),
});

// --- 4. wikipedia ---

type WikiSummary = {
  type: string;
  title: string;
  extract?: string;
  content_urls?: { desktop?: { page?: string } };
};

const MAX_EXTRACT = 700;
const SHORT_EXTRACT = 250;

export async function pobierzHaslo(
  { haslo }: { haslo: string },
  abortSignal?: AbortSignal,
) {
  const summary = (title: string) =>
    fetchJson<WikiSummary>(
      `https://pl.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replaceAll(" ", "_"))}`,
      abortSignal,
    );
  const unavailable = "Wikipedia nie odpowiada.";

  let page = await summary(haslo);
  // Nie ma artykułu o dokładnie takiej nazwie — bierzemy najlepszy wynik wyszukiwarki Wikipedii.
  if (page.status === 404) {
    const query = new URLSearchParams({
      action: "query",
      list: "search",
      srsearch: haslo,
      srlimit: "1",
      format: "json",
    });
    const found = await fetchJson<{ query?: { search: { title: string }[] } }>(
      `https://pl.wikipedia.org/w/api.php?${query}`,
      abortSignal,
    );
    if (!found.data) return niedostepne(unavailable);
    const title = found.data.query?.search[0]?.title;
    if (!title) return blad(`Nie znalazłem hasła „${haslo}” w polskiej Wikipedii.`);
    page = await summary(title);
  }
  if (!page.data?.extract) {
    return page.status === 200 ? blad(`Artykuł „${haslo}” nie ma streszczenia.`) : niedostepne(unavailable);
  }

  const { title, type, content_urls } = page.data;
  let extract = page.data.extract;
  // Streszczenie bywa jednym zdaniem. Wtedy bierzemy cały wstęp artykułu, a gdy się nie uda — zostaje samo streszczenie.
  if (extract.length < SHORT_EXTRACT && type !== "disambiguation") {
    const query = new URLSearchParams({
      action: "query",
      prop: "extracts",
      exintro: "1",
      explaintext: "1",
      titles: title,
      format: "json",
      formatversion: "2",
    });
    const intro = await fetchJson<{ query?: { pages: { extract?: string }[] } }>(
      `https://pl.wikipedia.org/w/api.php?${query}`,
      abortSignal,
    );
    extract = intro.data?.query?.pages[0]?.extract || extract;
  }
  extract = extract.replace(/\s+/g, " ").trim();
  return {
    tytul: title,
    streszczenie: extract.length > MAX_EXTRACT ? `${extract.slice(0, MAX_EXTRACT).trimEnd()}…` : extract,
    link: content_urls?.desktop?.page ?? `https://pl.wikipedia.org/wiki/${encodeURIComponent(title)}`,
    ...(type === "disambiguation" ? { uwaga: "To hasło ma kilka znaczeń. Dopytaj, o które chodzi." } : {}),
    zrodlo: "Wikipedia",
    pobrano: pobrano(),
  };
}

export const wikipedia = tool({
  description:
    "Krótkie streszczenie hasła z polskiej Wikipedii z linkiem do artykułu. " +
    "Użyj przy pytaniach o zabytki, miasta, osoby, historię i pojęcia, czyli o wiedzę, która nie zmienia się z dnia na dzień. " +
    "Do cen, godzin otwarcia i aktualności użyj wyszukiwania. Zawsze podaj link w odpowiedzi.",
  inputSchema: z.object({
    haslo: z.string().trim().min(2).max(120).describe("Hasło po polsku, w mianowniku, np. „Koloseum”"),
  }),
  execute: (input, { abortSignal }) => pobierzHaslo(input, abortSignal),
});

// --- 5. kalkulator ---

export const kalkulator = tool({
  description:
    "Dokładne działanie na dwóch liczbach. Użyj przy każdym liczeniu, np. budżetu wyjazdu, zamiast liczyć w pamięci. " +
    "Dłuższe obliczenie wykonaj po kolei, kilkoma wywołaniami.",
  inputSchema: z.object({
    dzialanie: z
      .enum(["dodaj", "odejmij", "pomnoz", "podziel", "potega", "procent"])
      .describe("odejmij: a − b; podziel: a ÷ b; potega: a do potęgi b; procent: a procent z liczby b"),
    a: z.number().describe("Pierwsza liczba"),
    b: z.number().describe("Druga liczba"),
  }),
  execute: async ({ dzialanie, a, b }) => {
    if (dzialanie === "podziel" && b === 0) return blad("Nie można dzielić przez zero.");
    const results = {
      dodaj: a + b,
      odejmij: a - b,
      pomnoz: a * b,
      podziel: a / b,
      potega: a ** b,
      procent: (a / 100) * b,
    };
    const wynik = results[dzialanie];
    if (!Number.isFinite(wynik)) return blad("Tego działania nie da się policzyć albo wynik jest za duży.");
    // Zaokrąglenie usuwa błędy typu 0,1 + 0,2 = 0,30000000000000004.
    return { dzialanie, a, b, wynik: Number(wynik.toPrecision(12)), pobrano: pobrano() };
  },
});

// --- 6. czas ---

export async function sprawdzCzas({ strefa }: { strefa: string }) {
  const now = new Date();
  try {
    const format = (options: Intl.DateTimeFormatOptions) =>
      new Intl.DateTimeFormat("pl-PL", { timeZone: strefa, ...options }).format(now);
    return {
      data: format({ year: "numeric", month: "long", day: "numeric" }),
      dataISO: new Intl.DateTimeFormat("sv-SE", { timeZone: strefa }).format(now),
      dzienTygodnia: format({ weekday: "long" }),
      godzina: format({ hour: "2-digit", minute: "2-digit" }),
      strefa,
      pobrano: pobrano(),
    };
  } catch {
    return blad(`Nie znam strefy czasowej „${strefa}”. Podaj ją w formie Kontynent/Miasto, np. Asia/Tokyo.`);
  }
}

export const czas = tool({
  description:
    "Aktualna data, dzień tygodnia i godzina w podanej strefie czasowej. " +
    "Użyj zawsze, gdy pytanie zależy od bieżącej daty lub godziny: „dziś”, „jutro”, „za ile dni”, " +
    "„która godzina w Tokio”. Nie zgaduj daty z pamięci.",
  inputSchema: z.object({
    strefa: z
      .string()
      .max(60)
      .default("Europe/Warsaw")
      .describe("Strefa czasowa IANA, np. Europe/Warsaw, Asia/Tokyo, America/New_York. Domyślnie Polska"),
  }),
  execute: (input) => sprawdzCzas(input),
});

// --- 7. notatki ---

type Note = { id: number; tresc: string; zapisano: string };

const MAX_NOTES = 50;

// Pamięć serwera: notatki znikają po restarcie i są wspólne dla wszystkich, którzy znają hasło.
// globalThis sprawia, że przetrwają odświeżenie kodu podczas pracy (npm run dev).
const memory = globalThis as typeof globalThis & { notatkiAgenta?: Note[] };

export const notatki = tool({
  description:
    "Zapisuje notatkę albo pokazuje zapisane notatki. Użyj „zapisz”, tylko gdy użytkownik prosi o zapisanie notatki. Fakty o samym użytkowniku zapisuje zapiszProfil, nie to narzędzie. " +
    "a „pokaz”, gdy pyta, co jest zapisane. Notatki znikają po restarcie serwera i nie wolno w nich trzymać haseł ani numerów dokumentów.",
  inputSchema: z.object({
    akcja: z.enum(["zapisz", "pokaz"]),
    tresc: z.string().trim().max(500).optional().describe("Treść notatki. Wymagana przy akcji „zapisz”"),
  }),
  execute: async ({ akcja, tresc }) => {
    const notes = (memory.notatkiAgenta ??= []);
    if (akcja === "pokaz") return { liczba: notes.length, notatki: notes, pobrano: pobrano() };
    if (!tresc) return blad("Brakuje treści notatki.");
    if (notes.length >= MAX_NOTES) return blad(`Pamięć jest pełna (limit ${MAX_NOTES} notatek).`);
    const note = { id: (notes.at(-1)?.id ?? 0) + 1, tresc, zapisano: pobrano() };
    notes.push(note);
    return { zapisana: note, liczba: notes.length, pobrano: pobrano() };
  },
});
