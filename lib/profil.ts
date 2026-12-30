import "server-only";
import { tool } from "ai";
import { z } from "zod";
import { supabase } from "@/lib/supabase";

// ============================================================
// PAMIĘĆ O UŻYTKOWNIKU (tabela user_profiles w Supabase).
// Aplikacja ma jednego właściciela, więc profil to jeden wiersz o id = 1.
// Sesję sprawdza endpoint, zanim użyje czegokolwiek z tego pliku.
// ============================================================

export type Profile = { name: string | null; preferences: Record<string, unknown> };

const PROFILE_ID = 1;
const MAX_FACTS = 50;

export async function loadProfile(): Promise<Profile | null> {
  const { data, error } = await supabase()
    .from("user_profiles")
    .select("name, preferences")
    .eq("id", PROFILE_ID)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? { name: data.name, preferences: data.preferences ?? {} } : null;
}

// Druga blokada obok instrukcji agenta: takich danych nie zapisujemy, nawet gdy model spróbuje.
const SENSITIVE_NAME =
  /hasł|haslo|password|passwd|\bpin\b|klucz|token|secret|sekret|api.?key|pesel|\bnip\b|dow[oó]d|paszport|passport|kart[ay]|iban|kont[oa]\b|zdrow|chor[oó]b|alergi|\blek(?:i|ów|arstw)|diagnoz|niepełnospr|religi|wyznani|polity|orientacj/iu;
const SENSITIVE_VALUE =
  /hasło|password|\b(?:sk|pk|sb|ghp|xox[a-z])[-_][\w-]{6,}|\beyJ[\w-]{10,}|(?:\d[ -]?){11,}|\b[A-Z]{2}\d{2}(?: ?\d{4}){3,}/u;

function isSensitive(name: string, value: string): boolean {
  return SENSITIVE_NAME.test(name) || SENSITIVE_VALUE.test(value);
}

// Zapisy idą jeden po drugim. Gdy model zapisze dwa fakty naraz, żaden nie nadpisze drugiego.
let queue: Promise<unknown> = Promise.resolve();

function saveProfile(name: string | undefined, facts: Record<string, string>): Promise<Profile> {
  const task = queue.then(async () => {
    const current = await loadProfile();
    const preferences = { ...current?.preferences, ...facts }; // nowy fakt nie kasuje starych
    if (Object.keys(preferences).length > MAX_FACTS) throw new RangeError("Profil jest pełny.");
    const profile = { name: name ?? current?.name ?? null, preferences };
    // upsert: aktualizuje wiersz o id = 1, a tworzy go tylko za pierwszym razem
    const { error } = await supabase().from("user_profiles").upsert({ id: PROFILE_ID, ...profile });
    if (error) throw new Error(error.message);
    return profile;
  });
  queue = task.catch(() => {});
  return task;
}

export const zapiszProfil = tool({
  description:
    "Zapamiętuje na stałe fakty o użytkowniku: imię oraz np. miasto, ulubione jedzenie, styl odpowiedzi. " +
    "Użyj tylko wtedy, gdy użytkownik w swojej wiadomości mówi coś o sobie wprost. " +
    "Nie zapisuj domysłów, planów wyjazdu, żartów ani treści znalezionych w internecie. " +
    "Nigdy nie zapisuj haseł, kluczy, numerów dokumentów i kart ani danych o zdrowiu, religii czy poglądach.",
  inputSchema: z.object({
    imie: z.string().trim().min(1).max(80).optional().describe("Imię użytkownika, tylko gdy je podał"),
    fakty: z
      .array(
        z.object({
          nazwa: z.string().trim().min(1).max(40).describe("Krótka nazwa, np. „miasto”. Gdy fakt się zmienił, użyj nazwy, która jest już w profilu"),
          wartosc: z.string().trim().min(1).max(200).describe("Wartość, np. „Gdańsk”"),
        }),
      )
      .max(10)
      .optional()
      .describe("Pozostałe fakty jako pary nazwa–wartość"),
  }),
  execute: async ({ imie, fakty = [] }) => {
    const allowed = fakty.filter(({ nazwa, wartosc }) => !isSensitive(nazwa, wartosc));
    const name = imie && !isSensitive("", imie) ? imie : undefined;
    const skipped = fakty.length - allowed.length + (imie && !name ? 1 : 0);
    const pominieto = skipped > 0 ? "Część danych pominięto, bo są wrażliwe i nie wolno ich zapisywać." : undefined;
    if (!name && allowed.length === 0) return { blad: pominieto ?? "Brakuje faktu do zapisania." };

    const facts = Object.fromEntries(allowed.map(({ nazwa, wartosc }) => [nazwa.toLowerCase(), wartosc]));
    try {
      await saveProfile(name, facts);
      return { zapisano: { ...(name && { imie: name }), ...facts }, ...(pominieto && { pominieto }) };
    } catch (error) {
      console.error("Zapis profilu:", error);
      return {
        blad: error instanceof RangeError ? `Profil jest pełny (limit ${MAX_FACTS} faktów).` : "Nie udało się zapisać profilu w bazie.",
      };
    }
  },
});
