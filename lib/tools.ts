import { generateImage, tool } from "ai";
import { z } from "zod";
import { MODEL_ID, imageModel, webSearchTool } from "@/lib/model";
import { czas, kalkulator, notatki, pobrano, pogoda, swieta, waluty, wikipedia } from "@/lib/narzedzia";
import { zapiszProfil } from "@/lib/profil";

// ============================================================
// NARZĘDZIA AGENTA.
// Model sam decyduje, którego użyć — na podstawie opisu (description).
// Narzędzia z danymi (pogoda, waluty itd.) są w lib/narzedzia.ts, a pamięć o użytkowniku w lib/profil.ts.
// Nowe narzędzie dopisz do listy na dole, a jego etykietę w app/components/Chat.tsx.
// ============================================================

// Najwięcej kroków modelu na jedno zadanie. Krok to jedno wywołanie modelu:
// albo sięga po narzędzie, albo pisze odpowiedź.
export const MAX_STEPS = 6;
export const MAX_IMAGE_PROMPT = 500;

// Wynik generowania obrazu — w tej postaci trafia do przeglądarki.
export type ImageResult = {
  image?: string; // obraz jako adres "data:image/png;base64,..."
  model?: string; // identyfikator modelu z odpowiedzi API
  error?: string; // komunikat po polsku, gdy się nie udało
};

// Dodatkowe informacje o odpowiedzi, które serwer dosyła do przeglądarki.
export type AgentMetadata = {
  model?: string; // model, który faktycznie odpowiedział
  fetchedAt?: string; // data i godzina odpowiedzi (dla listy „Źródła”)
  rozmowa?: number; // numer rozmowy w bazie
  niezapisana?: boolean; // true, gdy baza nie odpowiedziała i rozmowa się nie zapisze
  stoppedAtLimit?: number; // limit kroków, jeśli agent do niego doszedł
};

// Wspólna funkcja: używa jej endpoint /api/image oraz narzędzie generujObraz.
export async function createImage(prompt: string): Promise<ImageResult> {
  try {
    const result = await generateImage({ model: imageModel(), prompt });
    return {
      image: `data:${result.image.mediaType};base64,${result.image.base64}`,
      model: result.calls[0]?.response.modelId,
    };
  } catch {
    return {
      error: "Nie udało się wygenerować obrazu. Model obrazów może być teraz niedostępny — spróbuj za chwilę.",
    };
  }
}

// Function calling: zwykła funkcja napisana przez nas.
const generujObraz = tool({
  description:
    "Generuje obraz na podstawie opisu. Użyj, gdy użytkownik prosi o grafikę, plakat, logo, ilustrację lub zdjęcie. " +
    "Obraz zobaczy użytkownik w rozmowie — nie wklejaj go do odpowiedzi.",
  inputSchema: z.object({
    opis: z.string().min(1).max(MAX_IMAGE_PROMPT).describe("Dokładny opis obrazu: co na nim jest, styl, kolory"),
  }),
  execute: async ({ opis }) => createImage(opis),
  // Do przeglądarki idzie cały obraz, ale do modelu wraca tylko krótki tekst.
  toModelOutput: ({ output }) => ({
    type: "text",
    value: output.error ? `Błąd: ${output.error}` : "obraz wygenerowany",
  }),
});

const tools = {
  wyszukiwanie: webSearchTool(),
  generujObraz,
  pogoda,
  waluty,
  swieta,
  wikipedia,
  kalkulator,
  czas,
  notatki,
  zapiszProfil,
};

// Zmienne, bez których aplikacja nie działa. Sprawdzamy tylko, czy są — wartości nigdy nie zwracamy.
const REQUIRED_ENV = ["OPENROUTER_API_KEY", "CHAT_PASSWORD", "SESSION_SECRET"];

const diagnostyka = tool({
  description:
    "Stan aplikacji: nazwa modelu, lista narzędzi, limit kroków i czy wymagane zmienne środowiskowe są ustawione (tylko tak/nie). " +
    "Użyj, gdy ktoś pyta, jaki to model, co potrafisz, jakie masz narzędzia albo czemu coś nie działa.",
  inputSchema: z.object({}),
  execute: async () => ({
    model: MODEL_ID,
    narzedzia: [...Object.keys(tools), "diagnostyka"],
    limitKrokow: MAX_STEPS,
    zmienneUstawione: Object.fromEntries(REQUIRED_ENV.map((name) => [name, process.env[name] ? "tak" : "nie"])),
    pobrano: pobrano(),
  }),
});

export const agentTools = { ...tools, diagnostyka };
