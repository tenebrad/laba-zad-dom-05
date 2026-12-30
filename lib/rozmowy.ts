import "server-only";
import { generateText, type UIMessage } from "ai";
import { chatModel } from "@/lib/model";
import { TITLE_INSTRUCTIONS } from "@/lib/persona";
import { supabase } from "@/lib/supabase";
import type { AgentMetadata } from "@/lib/tools";

// ============================================================
// ZAPISANE ROZMOWY (tabele conversations i messages w Supabase).
// Żadna z tych funkcji nie sprawdza sesji. Robi to strona albo endpoint,
// zanim je wywoła.
// ============================================================

export type Conversation = { id: number; tytul: string; data: string; liczba: number };

const IMAGE_NOTE = "[obraz]";
const MAX_MESSAGES = 200; // tyle ostatnich wiadomości wczytujemy do czatu
const MAX_CONVERSATIONS = 200;
const NO_TITLE = "Rozmowa bez tytułu";

// Numer rozmowy z adresu strony albo z przeglądarki. Wszystko inne odrzucamy.
export function parseId(value: unknown): number | null {
  const id = typeof value === "string" && /^\d{1,15}$/.test(value) ? Number(value) : value;
  return typeof id === "number" && Number.isSafeInteger(id) && id > 0 ? id : null;
}

// Tekst wiadomości do bazy. Zamiast zdjęcia zapisujemy krótki dopisek.
export function messageText(message: UIMessage): string {
  return message.parts
    .map((part) => (part.type === "text" ? part.text : part.type === "file" ? IMAGE_NOTE : ""))
    .filter(Boolean)
    .join("\n")
    .trim();
}

export function withImageNotes(text: string, images: number): string {
  return [text.trim(), ...Array<string>(images).fill(IMAGE_NOTE)].filter(Boolean).join("\n\n");
}

// Zwraca podaną rozmowę, a gdy jej nie ma (nowa albo usunięta) — zakłada nową.
export async function openConversation(id: number | null, firstText: string): Promise<{ id: number; nowa: boolean }> {
  const db = supabase();
  if (id) {
    const { data, error } = await db.from("conversations").select("id").eq("id", id).maybeSingle();
    if (error) throw new Error(error.message);
    if (data) return { id: data.id, nowa: false };
  }
  // Tytuł tymczasowy. Po pierwszej odpowiedzi zastąpi go tytuł od modelu.
  const { data, error } = await db
    .from("conversations")
    .insert({ title: firstText.replace(/\s+/g, " ").slice(0, 60) || NO_TITLE })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return { id: data.id, nowa: true };
}

export type Turn = {
  pytanie: { id: string; tekst: string; czas: Date };
  odpowiedz: { id: string; tekst: string; czas: Date };
};

// Pytanie i odpowiedź trafiają do bazy jednym zapisem. Powtórzony zapis tej samej wiadomości
// baza pomija dzięki unikalnej parze conversation_id + client_id.
export async function saveTurn(conversationId: number, { pytanie, odpowiedz }: Turn): Promise<void> {
  const row = (role: "user" | "assistant", { id, tekst, czas }: Turn["pytanie"]) => ({
    conversation_id: conversationId,
    client_id: id,
    role,
    content: tekst,
    created_at: czas.toISOString(),
  });
  const { error } = await supabase()
    .from("messages")
    .upsert([row("user", pytanie), row("assistant", odpowiedz)], {
      onConflict: "conversation_id,client_id",
      ignoreDuplicates: true,
    });
  if (error) throw new Error(error.message);
}

export async function loadMessages(conversationId: number): Promise<UIMessage<AgentMetadata>[]> {
  const { data, error } = await supabase()
    .from("messages")
    .select("id, client_id, role, content")
    .eq("conversation_id", conversationId)
    .in("role", ["user", "assistant"])
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(MAX_MESSAGES);
  if (error) throw new Error(error.message);
  return data.reverse().map(({ id, client_id, role, content }) => ({
    id: client_id ?? String(id),
    role: role === "user" ? "user" : "assistant",
    metadata: { rozmowa: conversationId },
    parts: [{ type: "text", text: content ?? "" }],
  }));
}

// Rozmowa, w której ostatnio coś napisano.
export async function lastConversationId(): Promise<number | null> {
  const { data, error } = await supabase()
    .from("messages")
    .select("conversation_id")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data?.conversation_id ?? null;
}

export async function listConversations(): Promise<Conversation[]> {
  const { data, error } = await supabase()
    .from("conversations")
    .select("id, title, created_at, messages(count), ostatnia:messages(created_at)")
    .order("created_at", { ascending: false })
    .order("created_at", { referencedTable: "ostatnia", ascending: false })
    .limit(1, { referencedTable: "ostatnia" })
    .limit(MAX_CONVERSATIONS);
  if (error) throw new Error(error.message);
  return data
    .map(({ id, title, created_at, messages, ostatnia }) => ({
      id: id as number,
      tytul: (title as string | null) || NO_TITLE,
      czas: new Date(ostatnia[0]?.created_at ?? created_at),
      liczba: messages[0]?.count ?? 0,
    }))
    .filter(({ liczba }) => liczba > 0) // rozmowa, na którą agent właśnie odpowiada, jeszcze jest pusta
    .sort((a, b) => b.czas.getTime() - a.czas.getTime())
    .map(({ czas, ...rest }) => ({
      ...rest,
      data: czas.toLocaleString("pl-PL", { timeZone: "Europe/Warsaw", dateStyle: "long", timeStyle: "short" }),
    }));
}

// Wiadomości znikają razem z rozmową, bo baza usuwa je kaskadowo (on delete cascade).
export async function deleteConversation(id: number): Promise<void> {
  const { error } = await supabase().from("conversations").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

// Tytuł od modelu: 3–5 słów. Gdy dwa razy wyjdzie inaczej, zostaje początek pierwszej wiadomości.
export async function nameConversation(id: number, { pytanie, odpowiedz }: Turn): Promise<void> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const { text } = await generateText({
      model: chatModel(),
      instructions: TITLE_INSTRUCTIONS,
      prompt: `Podróżny: ${pytanie.tekst.slice(0, 1000)}\n\nDoradca: ${odpowiedz.tekst.slice(0, 1500)}`,
    });
    const title = text.trim().split("\n")[0].replace(/^[„"'*#\s]+|[”"'*.\s]+$/g, "");
    const words = title.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
    if (words < 3 || words > 5 || title.length > 80) continue;
    const { error } = await supabase().from("conversations").update({ title }).eq("id", id);
    if (error) throw new Error(error.message);
    return;
  }
}
