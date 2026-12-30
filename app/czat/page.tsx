import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { hasSession } from "@/lib/session";
import { BOT_NAME, IMAGE_SUGGESTIONS, botIntro } from "@/lib/persona";
import { loadProfile } from "@/lib/profil";
import { loadMessages, parseId } from "@/lib/rozmowy";
import Chat from "../components/Chat";
import Login from "../components/Login";

export const metadata: Metadata = { title: "Czat podróżny" };

type Search = Promise<{ rozmowa?: string | string[] }>;

// Czat zaczyna się od pustej rozmowy. Wyjątek to ?rozmowa=12, czyli kliknięcie w historii.
async function startMessages(searchParams: Search) {
  const id = parseId((await searchParams).rozmowa);
  return id ? loadMessages(id) : [];
}

// Serwer sprawdza ciasteczko sesji i decyduje, co pokazać: ekran hasła czy czat.
async function Gate({ searchParams }: { searchParams: Search }) {
  await connection(); // ta część strony powstaje przy każdym wejściu, nie podczas budowania
  if (!(await hasSession())) return <Login botName={BOT_NAME} />;

  const [messages, profile] = await Promise.all([
    startMessages(searchParams).catch((error) => {
      console.error("Wczytywanie rozmowy:", error);
      return null;
    }),
    loadProfile().catch((error) => {
      console.error("Wczytywanie profilu:", error);
      return null;
    }),
  ]);
  return (
    <Chat
      key={crypto.randomUUID()} // każde wejście zaczyna od stanu z bazy, bez resztek poprzedniej rozmowy
      botName={BOT_NAME}
      intro={botIntro(profile?.name)}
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
