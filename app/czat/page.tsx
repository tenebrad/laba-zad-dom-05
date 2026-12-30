import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { hasSession } from "@/lib/session";
import { BOT_INTRO, BOT_NAME, IMAGE_SUGGESTIONS } from "@/lib/persona";
import { lastConversationId, loadMessages, parseId } from "@/lib/rozmowy";
import Chat from "../components/Chat";
import Login from "../components/Login";

export const metadata: Metadata = { title: "Czat podróżny" };

type Search = Promise<{ rozmowa?: string | string[]; nowa?: string | string[] }>;

// Którą rozmowę pokazać: ?rozmowa=12 — tę z historii, ?nowa=1 — pustą, bez niczego — ostatnią.
async function startMessages(searchParams: Search) {
  const { rozmowa, nowa } = await searchParams;
  if (nowa) return [];
  const id = rozmowa ? parseId(rozmowa) : await lastConversationId();
  return id ? loadMessages(id) : [];
}

// Serwer sprawdza ciasteczko sesji i decyduje, co pokazać: ekran hasła czy czat.
async function Gate({ searchParams }: { searchParams: Search }) {
  await connection(); // ta część strony powstaje przy każdym wejściu, nie podczas budowania
  if (!(await hasSession())) return <Login botName={BOT_NAME} />;

  const messages = await startMessages(searchParams).catch((error) => {
    console.error("Wczytywanie rozmowy:", error);
    return null;
  });
  return (
    <Chat
      key={crypto.randomUUID()} // każde wejście zaczyna od stanu z bazy, bez resztek poprzedniej rozmowy
      botName={BOT_NAME}
      intro={BOT_INTRO}
      imageSuggestions={IMAGE_SUGGESTIONS}
      initialMessages={messages ?? []}
      loadFailed={messages === null}
    />
  );
}

export default function ChatPage({ searchParams }: { searchParams: Search }) {
  return (
    <main className="app">
      <Suspense fallback={<p className="muted">Ładowanie…</p>}>
        <Gate searchParams={searchParams} />
      </Suspense>
    </main>
  );
}
