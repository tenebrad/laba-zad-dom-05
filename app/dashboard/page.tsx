import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { BOT_NAME } from "@/lib/persona";
import { hasSession } from "@/lib/session";
import Dashboard from "../components/Dashboard";
import Login from "../components/Login";

export const metadata: Metadata = { title: "Dashboard podróży" };

// Bez sesji zamiast dashboardu widać ekran hasła. Po zalogowaniu zostajesz na tej stronie.
async function Gate() {
  await connection();
  if (!(await hasSession())) return <Login botName={BOT_NAME} />;
  const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Warsaw" });
  return <Dashboard today={today} />;
}

export default function DashboardPage() {
  return (
    <main className="app">
      <Suspense fallback={<p className="muted">Ładowanie…</p>}>
        <Gate />
      </Suspense>
    </main>
  );
}
