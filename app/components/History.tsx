"use client";

import { useState } from "react";
import Link from "next/link";
import type { Conversation } from "@/lib/rozmowy";
import ThemeSwitch from "./ThemeSwitch";

function countLabel(count: number): string {
  return count === 1 ? "1 wiadomość" : `${count} wiadomości`;
}

// Lista zapisanych rozmów. initial = null oznacza, że baza nie odpowiedziała.
export default function History({ initial, emptyText }: { initial: Conversation[] | null; emptyText: string }) {
  const [removed, setRemoved] = useState<number[]>([]);
  const [asking, setAsking] = useState<number | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const list = initial?.filter(({ id }) => !removed.includes(id));

  async function remove(id: number) {
    setDeleting(true);
    setError("");
    const response = await fetch(`/api/rozmowy/${id}`, { method: "DELETE" }).catch(() => null);
    const data = await response?.json().catch(() => null);
    setDeleting(false);
    setAsking(null);
    if (response?.ok) setRemoved((ids) => [...ids, id]);
    else setError(data?.error ?? "Nie udało się usunąć rozmowy. Spróbuj ponownie.");
  }

  return (
    <div className="card">
      <header>
        <h1>Historia rozmów</h1>
        <div className="header-actions">
          <Link className="button-link" href="/czat" prefetch={false}>
            Wróć do czatu
          </Link>
          <Link className="button-link strong" href="/czat?nowa=1" prefetch={false}>
            Nowa rozmowa
          </Link>
          <ThemeSwitch />
        </div>
      </header>

      {error && <p className="error">{error}</p>}
      {!list && <p className="error">Nie udało się wczytać rozmów. Odśwież stronę za chwilę.</p>}
      {list?.length === 0 && <div className="message assistant">{emptyText}</div>}
      {list && list.length > 0 && (
        <ul className="history">
          {list.map(({ id, tytul, data, liczba }) => (
            <li key={id}>
              <Link href={`/czat?rozmowa=${id}`} prefetch={false}>
                <strong>{tytul}</strong>
                <span className="small">
                  {data} · {countLabel(liczba)}
                </span>
              </Link>
              {asking === id ? (
                <div className="history-confirm" role="group" aria-label={`Usunąć rozmowę ${tytul}?`}>
                  <span>Usunąć na zawsze?</span>
                  <button type="button" className="danger" onClick={() => remove(id)} disabled={deleting}>
                    {deleting ? "Usuwam…" : "Tak, usuń"}
                  </button>
                  <button type="button" onClick={() => setAsking(null)} disabled={deleting}>
                    Anuluj
                  </button>
                </div>
              ) : (
                <button type="button" onClick={() => setAsking(id)} disabled={deleting} aria-label={`Usuń rozmowę ${tytul}`}>
                  Usuń
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
