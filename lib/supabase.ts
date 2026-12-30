import "server-only"; // import w komponencie przeglądarkowym zatrzyma build
import { createClient } from "@supabase/supabase-js";

// Jedyne miejsce, w którym aplikacja łączy się z bazą. Działa wyłącznie na serwerze.
// SUPABASE_SECRET_KEY omija zabezpieczenia RLS, więc nie może trafić do przeglądarki.
// Zanim wywołasz tę funkcję, sprawdź sesję (hasSession z lib/session.ts).
export function supabase() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (!url || !key) throw new Error("Brak SUPABASE_URL albo SUPABASE_SECRET_KEY w konfiguracji.");
  if (key.startsWith("sb_publishable_")) {
    throw new Error("W SUPABASE_SECRET_KEY jest klucz publishable. Wpisz klucz secret (zaczyna się od sb_secret_).");
  }
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
