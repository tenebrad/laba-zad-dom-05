import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { hasSession } from "@/lib/session";
import { BOT_INTRO, BOT_NAME, IMAGE_SUGGESTIONS } from "@/lib/persona";
import Chat from "../components/Chat";
import Login from "../components/Login";

export const metadata: Metadata = { title: "Czat podróżny" };

// Serwer sprawdza ciasteczko sesji i decyduje, co pokazać: ekran hasła czy czat.
async function Gate() {
  await connection(); // ta część strony powstaje przy każdym wejściu, nie podczas budowania
  const loggedIn = await hasSession();
  return loggedIn ? (
    <Chat
      botName={BOT_NAME}
      intro={BOT_INTRO}
      imageSuggestions={IMAGE_SUGGESTIONS}
    />
  ) : (
    <Login botName={BOT_NAME} />
  );
}

export default function ChatPage() {
  return (
    <main className="app">
      <Suspense fallback={<p className="muted">Ładowanie…</p>}>
        <Gate />
      </Suspense>
    </main>
  );
}
