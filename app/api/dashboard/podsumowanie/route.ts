import { Output, generateText } from "ai";
import { z } from "zod";
import { cardTitle, describeCity, summaryRequestSchema, type Summary, type SummaryCity } from "@/lib/dashboard";
import { chatModel, isModelConfigured } from "@/lib/model";
import { COMPARE_INSTRUCTIONS, SUMMARY_INSTRUCTIONS } from "@/lib/persona";
import { hasSession } from "@/lib/session";

export const maxDuration = 60;

// Które źródła zawiodły. Liczy to serwer, więc informacja o braku nie zależy od modelu.
function missingSources(cities: SummaryCity[]): string[] {
  return cities.flatMap(({ miasto, karty }) =>
    karty
      .filter((card) => card.stan === "brak")
      .map((card) => `${cardTitle(card.id)} (${card.zrodlo})${cities.length > 1 ? `: ${miasto}` : ""}`),
  );
}

export async function POST(req: Request) {
  // Najpierw sesja. Bez niej nie dotykamy modelu.
  if (!(await hasSession())) {
    return Response.json({ error: "Brak dostępu. Zaloguj się hasłem." }, { status: 401 });
  }
  const parsed = summaryRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return Response.json({ error: "Brak danych z kart." }, { status: 400 });

  const { data, miasta } = parsed.data;
  const braki = missingSources(miasta);
  const compare = miasta.length === 2;

  // Bez danych nie ma czego podsumowywać, więc nie pytamy modelu, żeby niczego nie wymyślił.
  const empty = miasta.filter(({ karty }) => karty.every((card) => card.stan === "brak"));
  if (empty.length > 0) {
    const tekst = compare
      ? `Nie polecę żadnego miasta, bo nie mam danych dla: ${empty.map(({ miasto }) => miasto).join(", ")}. Spróbuj odświeżyć.`
      : "Nie mam żadnych danych, więc nie przygotuję podsumowania. Spróbuj odświeżyć.";
    return Response.json({ braki, tekst } satisfies Summary);
  }

  if (!isModelConfigured()) {
    return Response.json({ braki, error: "Brak OPENROUTER_API_KEY w konfiguracji." }, { status: 500 });
  }

  const prompt = `Data wyjazdu: ${data}\n\n${miasta.map(describeCity).join("\n\n")}`;
  try {
    if (!compare) {
      const { text } = await generateText({
        model: chatModel(),
        instructions: SUMMARY_INSTRUCTIONS,
        prompt,
        abortSignal: req.signal,
      });
      if (!text.trim()) throw new Error("Pusta odpowiedź modelu");
      return Response.json({ braki, tekst: text.trim() } satisfies Summary);
    }

    // Lista dozwolonych nazw sprawia, że model może polecić tylko jedno z dwóch porównywanych miast.
    const { output } = await generateText({
      model: chatModel(),
      instructions: COMPARE_INSTRUCTIONS,
      prompt,
      output: Output.object({
        schema: z.object({
          polecane: z.enum([miasta[0].miasto, miasta[1].miasto]).describe("Miasto, które polecasz"),
          uzasadnienie: z.string().min(1).describe("2–4 zdania po polsku, z konkretnymi danymi z kart obu miast"),
        }),
      }),
      abortSignal: req.signal,
    });
    return Response.json({ braki, tekst: output.uzasadnienie, polecane: output.polecane } satisfies Summary);
  } catch {
    return Response.json(
      { braki, error: "Agent nie przygotował podsumowania. Karty powyżej działają bez niego, możesz spróbować odświeżyć." },
      { status: 502 },
    );
  }
}
