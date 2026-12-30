import { nearestAirport } from "@/lib/lotniska";
import { hasSession } from "@/lib/session";

// Lotnisko najbliższe osobie, która kliknęła miasto. Położenie ustalamy w przybliżeniu, po adresie IP.
export async function GET(req: Request) {
  if (!(await hasSession())) {
    return Response.json({ error: "Brak dostępu. Zaloguj się hasłem." }, { status: 401 });
  }
  const airport = await nearestAirport(req.headers, req.signal);
  if (!airport) {
    return Response.json(
      { error: "Nie udało się ustalić Twojej lokalizacji. Napisz w czacie, skąd chcesz lecieć." },
      { status: 502 },
    );
  }
  return Response.json(airport);
}
