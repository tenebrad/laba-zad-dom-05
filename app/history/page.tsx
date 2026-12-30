import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { BOT_NAME, HISTORY_EMPTY } from "@/lib/persona";
import { listConversations } from "@/lib/rozmowy";
import { hasSession } from "@/lib/session";
import History from "../components/History";
import Login from "../components/Login";

export const metadata: Metadata = { title: "Historia rozmów" };

// Bez sesji widać ekran hasła, a baza nie jest pytana o nic.
async function Gate() {
  await connection();
  if (!(await hasSession())) return <Login botName={BOT_NAME} />;
  const list = await listConversations().catch((error) => {
    console.error("Lista rozmów:", error);
    return null;
  });
  return <History initial={list} emptyText={HISTORY_EMPTY} />;
}

export default function HistoryPage() {
  return (
    <main className="app">
      <Suspense fallback={<p className="muted">Ładowanie…</p>}>
        <Gate />
      </Suspense>
    </main>
  );
}
