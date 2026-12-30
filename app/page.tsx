import { Suspense } from "react";
import { connection } from "next/server";
import { hasSession } from "@/lib/session";
import { BOT_NAME } from "@/lib/persona";
import Choice from "./components/Choice";
import Login from "./components/Login";

// Serwer sprawdza ciasteczko sesji i decyduje, co pokazać: ekran hasła czy wybór między czatem a dashboardem.
async function Gate() {
  await connection(); // ta część strony powstaje przy każdym wejściu, nie podczas budowania
  const loggedIn = await hasSession();
  return loggedIn ? <Choice botName={BOT_NAME} /> : <Login botName={BOT_NAME} />;
}

export default function Home() {
  return (
    <main className="app">
      <Suspense fallback={<p className="muted">Ładowanie…</p>}>
        <Gate />
      </Suspense>
    </main>
  );
}
