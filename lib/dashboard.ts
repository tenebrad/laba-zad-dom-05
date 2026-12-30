import { z } from "zod";
import type { SourceGroup } from "@/lib/zrodla";

// Wspólny opis kart dashboardu: używa go serwer (lib/karty.ts) i przeglądarka.

export const CARDS = [
  { id: "pogoda", title: "Pogoda", source: "Open-Meteo" },
  { id: "waluty", title: "Waluty", source: "NBP" },
  { id: "swieta", title: "Święta", source: "Nager.Date" },
  { id: "wikipedia", title: "Wikipedia", source: "Wikipedia" },
  { id: "czas", title: "Czas", source: "zegar serwera" },
] as const;

export type CardId = (typeof CARDS)[number]["id"];

const cardId = z.enum(["pogoda", "waluty", "swieta", "wikipedia", "czas"]);

// Karta ma dane („ok”) albo mówi, że ich nie ma („brak”). Nie ma trzeciej możliwości, np. danych zastępczych.
export const cardSchema = z.discriminatedUnion("stan", [
  z.object({
    id: cardId,
    stan: z.literal("ok"),
    wartosc: z.string().max(1000), // wartość z jednostką
    szczegoly: z.array(z.string().max(300)).max(6),
    link: z.url({ protocol: /^https$/ }).optional(),
    zrodlo: z.string().max(100),
    pobrano: z.string().max(40),
  }),
  z.object({
    id: cardId,
    stan: z.literal("brak"),
    powod: z.string().max(300),
    chwilowy: z.boolean(), // true, gdy odświeżenie może pomóc
    zrodlo: z.string().max(100),
    pobrano: z.string().max(40),
  }),
]);

export type Card = z.infer<typeof cardSchema>;

export const querySchema = z.object({
  miasto: z.string().trim().min(2).max(80),
  data: z.iso.date(),
});

// Karty jednego miasta, wysyłane do podsumowania.
const citySchema = z.object({
  miasto: z.string().trim().min(2).max(80),
  kraj: z.string().max(80),
  karty: z.array(cardSchema).length(CARDS.length),
});

export const summaryRequestSchema = z.object({
  data: z.iso.date(),
  miasta: z.array(citySchema).min(1).max(2),
});

export type SummaryRequest = z.infer<typeof summaryRequestSchema>;

export type SummaryCity = SummaryRequest["miasta"][number];

export const cardTitle = (id: CardId): string => CARDS.find((card) => card.id === id)?.title ?? id;

// Model dostaje dokładnie to, co widać na kartach.
export function describeCity({ miasto, kraj, karty }: SummaryCity): string {
  const lines = karty.map((card) =>
    card.stan === "ok"
      ? `- ${cardTitle(card.id)}: ${[card.wartosc, ...card.szczegoly].join("; ")}`
      : `- ${cardTitle(card.id)}: BRAK DANYCH`,
  );
  return `Miasto: ${miasto}${kraj ? ` (${kraj})` : ""}\n${lines.join("\n")}`;
}

// Hotele i restauracje pochodzą z wyszukiwarki, więc zawsze mają źródła.
export type Stays = {
  tekst: string;
  zrodla: SourceGroup[];
  pobrano: string;
};

export type Summary = {
  braki: string[]; // których źródeł zabrakło — ustala serwer, nie model
  tekst: string;
  polecane?: string; // tylko w trybie „Porównaj”
};

// Kolejne wiersze odpowiedzi /api/dashboard: najpierw miejsce, potem karty w miarę pobierania.
export type DashboardLine = { typ: "miejsce"; miasto: string; kraj: string } | { typ: "karta"; karta: Card };
