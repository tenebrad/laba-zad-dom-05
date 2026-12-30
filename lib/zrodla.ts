// ============================================================
// PODZIAŁ ŹRÓDEŁ NA KATEGORIE: loty, hotele, restauracje, miejsca.
// Wyszukiwarka nie mówi, czego dotyczy strona, więc rozpoznajemy to po słowach
// w tytule, potem w adresie, a na końcu w treści. Używa tego czat i dashboard.
// ============================================================

export type Source = { url: string; tytul: string; tresc?: string };
export type SourceGroup = { nazwa: string; zrodla: { url: string; tytul: string }[] };

// Najwięcej lotów w odpowiedzi agenta i najwięcej źródeł w kategorii „Loty”.
export const MAX_FLIGHTS = 5;

const CATEGORIES = [
  {
    nazwa: "Loty",
    slowa: /\b(flights?|fly|airlines?|airways|airports?|loty|lotów|lotnisk\w*|lotnicz\w*|przelot\w*|samolot\w*)/gi,
  },
  {
    nazwa: "Hotele",
    slowa: /\b(hotel\w*|hostel\w*|resorts?|albergo|apartments?|apartament\w*|accommodations?|nocleg\w*|where to stay|places to stay|booking\.com)/gi,
  },
  {
    nazwa: "Restauracje",
    slowa: /\b(restaura\w*|ristorante|trattoria|taverna?s?|bistro\w*|eat|eating|dining|foodie?s?|cuisine|kuchni\w*|jedzeni\w*|gdzie zjeść|food|menus?|pizz\w*|cucina|forno|baker(?:y|ies)|caf[eé]s?|kawiarni\w*)/gi,
  },
  {
    nazwa: "Miejsca do zwiedzenia",
    slowa:
      /\b(attractions?|things to (?:do|see)|sightseeing|sights|landmarks?|museums?|museo|musée|monuments?|itinerar\w*|what to (?:do|see)|places to (?:visit|see)|must[- ]see|atrakcj\w*|zabytk\w*|zwiedz\w*|muze\w*|co zobaczyć)/gi,
  },
];

const OTHER = "Inne";

// Wygrywa słowo, które stoi najwcześniej: „restaurants near Hotel X” to strona o restauracjach.
function firstMatch(text: string): string | undefined {
  return CATEGORIES.map(({ nazwa, slowa }) => ({ nazwa, miejsce: text.search(slowa) }))
    .filter(({ miejsce }) => miejsce >= 0)
    .sort((a, b) => a.miejsce - b.miejsce)[0]?.nazwa;
}

// W długiej treści wygrywa kategoria, której słowa padają najczęściej.
function mostFrequent(text: string): string | undefined {
  return CATEGORIES.map(({ nazwa, slowa }) => ({ nazwa, ile: text.match(slowa)?.length ?? 0 }))
    .filter(({ ile }) => ile > 0)
    .sort((a, b) => b.ile - a.ile)[0]?.nazwa;
}

function readableUrl(url: string): string {
  try {
    return decodeURIComponent(url).replace(/[-_/+]/g, " ");
  } catch {
    return url;
  }
}

function categoryOf({ url, tytul, tresc = "" }: Source): string {
  return firstMatch(tytul) ?? firstMatch(readableUrl(url)) ?? mostFrequent(tresc) ?? OTHER;
}

// Zwraca tylko niepuste kategorie, zawsze w tej samej kolejności i bez powtórzonych adresów.
export function groupSources(sources: Source[], limit = Infinity): SourceGroup[] {
  const unique = [...new Map(sources.map((source) => [source.url, source])).values()];
  return [...CATEGORIES.map(({ nazwa }) => nazwa), OTHER]
    .map((nazwa) => ({
      nazwa,
      zrodla: unique
        .filter((source) => categoryOf(source) === nazwa)
        .slice(0, nazwa === "Loty" ? Math.min(limit, MAX_FLIGHTS) : limit)
        .map(({ url, tytul }) => ({ url, tytul })),
    }))
    .filter(({ zrodla }) => zrodla.length > 0);
}
