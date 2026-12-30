import { querySchema, type DashboardLine } from "@/lib/dashboard";
import { findDestination, loadCards } from "@/lib/karty";
import { hasSession } from "@/lib/session";

export const maxDuration = 60;

// Karty jednego miasta. Każda trafia do przeglądarki, gdy tylko się pobierze (jeden wiersz JSON na kartę).
export async function POST(req: Request) {
  if (!(await hasSession())) {
    return Response.json({ error: "Brak dostępu. Zaloguj się hasłem." }, { status: 401 });
  }
  const query = querySchema.safeParse(await req.json().catch(() => null));
  if (!query.success) {
    return Response.json({ error: "Podaj nazwę miasta i poprawną datę." }, { status: 400 });
  }
  const { miasto, data } = query.data;
  if (data < new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Warsaw" })) {
    return Response.json({ error: "Ta data już minęła. Wybierz dzisiejszą albo późniejszą." }, { status: 400 });
  }

  const place = await findDestination(miasto, req.signal);
  if (!place) {
    return Response.json({ error: `Nie znalazłem miasta „${miasto}”. Sprawdź pisownię.` }, { status: 404 });
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (line: DashboardLine) => {
        // Przeglądarka mogła już przerwać połączenie, np. po ponownym kliknięciu „Sprawdź”.
        if (!req.signal.aborted) controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`));
      };
      send({ typ: "miejsce", miasto: place.miasto, kraj: place.nazwaKraju });
      await Promise.all(loadCards(place, data, req.signal).map(async (card) => send({ typ: "karta", karta: await card })));
      if (!req.signal.aborted) controller.close();
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}
