import { generateText } from "ai";
import { describeCity, summaryRequestSchema, type Stays } from "@/lib/dashboard";
import { chatModel, isModelConfigured, webSearchTool } from "@/lib/model";
import { STAYS_INSTRUCTIONS } from "@/lib/persona";
import { hasSession } from "@/lib/session";

export const maxDuration = 60;

const MAX_SOURCES = 8;

// Trzy hotele i trzy restauracje dla jednego miasta, znalezione wyszukiwarką.
export async function POST(req: Request) {
  // Najpierw sesja. Bez niej nie dotykamy modelu.
  if (!(await hasSession())) {
    return Response.json({ error: "Brak dostępu. Zaloguj się hasłem." }, { status: 401 });
  }
  const parsed = summaryRequestSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success || parsed.data.miasta.length !== 1) {
    return Response.json({ error: "Brak danych z kart." }, { status: 400 });
  }
  if (!isModelConfigured()) {
    return Response.json({ error: "Brak OPENROUTER_API_KEY w konfiguracji." }, { status: 500 });
  }

  const { data, miasta } = parsed.data;
  try {
    const { text, sources } = await generateText({
      model: chatModel(),
      instructions: STAYS_INSTRUCTIONS,
      prompt: `Data wyjazdu: ${data}\n\n${describeCity(miasta[0])}`,
      tools: { wyszukiwanie: webSearchTool() },
      abortSignal: req.signal,
    });
    const links = new Map<string, string>();
    for (const source of sources) {
      if (source.sourceType === "url" && /^https?:\/\//.test(source.url)) links.set(source.url, source.title || source.url);
    }
    // Bez źródeł nazwy mogłyby być zmyślone, więc wolimy nie pokazać nic.
    if (!text.trim() || links.size === 0) throw new Error("Brak odpowiedzi opartej na źródłach");
    return Response.json({
      tekst: text.trim().replace(/\n{2,}/g, "\n"),
      zrodla: [...links].slice(0, MAX_SOURCES).map(([url, tytul]) => ({ url, tytul })),
      pobrano: new Date().toLocaleString("pl-PL", { timeZone: "Europe/Warsaw", dateStyle: "short", timeStyle: "medium" }),
    } satisfies Stays);
  } catch {
    return Response.json({ error: "Nie udało się znaleźć hoteli i restauracji. Spróbuj odświeżyć." }, { status: 502 });
  }
}
