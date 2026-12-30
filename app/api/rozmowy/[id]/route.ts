import { deleteConversation, parseId } from "@/lib/rozmowy";
import { hasSession } from "@/lib/session";

// Usuwa rozmowę razem z wiadomościami.
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  // Najpierw sesja. Bez niej nie dotykamy bazy.
  if (!(await hasSession())) {
    return Response.json({ error: "Brak dostępu. Zaloguj się hasłem." }, { status: 401 });
  }
  const id = parseId((await params).id);
  if (!id) return Response.json({ error: "Nieprawidłowy numer rozmowy." }, { status: 400 });
  try {
    await deleteConversation(id);
    return Response.json({ ok: true });
  } catch (error) {
    console.error("Usuwanie rozmowy:", error);
    return Response.json({ error: "Nie udało się usunąć rozmowy. Spróbuj ponownie." }, { status: 502 });
  }
}
