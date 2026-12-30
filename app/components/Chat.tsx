"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, getToolName, isToolUIPart, type FileUIPart, type UIMessage } from "ai";
import type { AgentMetadata, ImageResult } from "@/lib/tools";
import type { Place } from "@/lib/miejsca";
import { groupSources } from "@/lib/zrodla";
import CityIcon from "./CityIcon";
import Formatted from "./Formatted";
import Icon from "./Icon";
import LogoutButton from "./LogoutButton";
import { usePlaces } from "./PlacesProvider";
import SourceList from "./SourceList";
import ThemeSwitch from "./ThemeSwitch";

type Analysis = {
  category: string;
  priority: string;
  draft: string;
  needs_review: boolean;
};

type AgentMessage = UIMessage<AgentMetadata>;

// Obraz z przycisku „Wygeneruj obraz”. Pamiętamy, po której wiadomości go pokazać.
type GeneratedImage = ImageResult & { id: number; prompt: string; after: number };

// Etykiety narzędzi pokazywane nad odpowiedzią. Dodajesz narzędzie — dopisz je tutaj.
const TOOL_LABELS: Record<string, string> = {
  wyszukiwanie: "🔎 wyszukiwanie",
  generujObraz: "🎨 generujObraz",
  pogoda: "🌤️ pogoda",
  waluty: "💱 waluty",
  swieta: "🎉 święta",
  wikipedia: "📖 wikipedia",
  kalkulator: "🧮 kalkulator",
  czas: "🕒 czas",
  notatki: "📝 notatki",
  zapiszProfil: "🧠 zapiszProfil",
  diagnostyka: "🩺 diagnostyka",
};

// Wynik kliknięcia w miasto: najbliższe lotnisko i link do sprawdzenia lotu.
type Flight = { city: string; from: string; code: string; km: number; link: string };

function flightLink(from: string, to: string) {
  const query = `Flights from ${from} to ${to} one way`;
  return `https://www.google.com/travel/flights?q=${encodeURIComponent(query)}`;
}

const ALLOWED_IMAGES = ["image/jpeg", "image/png", "image/webp"];
const MAX_FILE_BYTES = 4 * 1024 * 1024;
const MAX_IMAGE_PROMPT = 500;

// Numer rozmowy przychodzi z serwera razem z odpowiedzią, a przy wczytanych wiadomościach — z bazy.
// Brak numeru oznacza nową rozmowę: serwer założy ją przy pierwszej wiadomości.
function conversationOf(messages: AgentMessage[]): number | undefined {
  return messages.findLast((message) => message.metadata?.rozmowa)?.metadata?.rozmowa;
}

// Rozmowa idzie do /api/agent w trybie "chat". Wygenerowanych obrazów nie odsyłamy
// z powrotem na serwer — są duże, a modelowi wystarcza informacja, że obraz powstał.
const transport = new DefaultChatTransport<AgentMessage>({
  api: "/api/agent",
  prepareSendMessagesRequest: ({ messages }) => ({
    body: {
      mode: "chat",
      rozmowa: conversationOf(messages),
      messages: messages.map((message) => ({
        ...message,
        parts: message.parts.map((part) =>
          part.type === "tool-generujObraz" && part.state === "output-available"
            ? { ...part, output: { model: (part.output as ImageResult).model } }
            : part,
        ),
      })),
    },
  }),
});

// Kroki agenta po kolei. Każdy krok to lista narzędzi, bo model może użyć kilku naraz.
// Wyszukiwanie wykonuje OpenRouter, więc rozpoznajemy je po źródłach dołączonych do odpowiedzi.
function toolSteps(message: AgentMessage): string[][] {
  const steps: string[][] = [[]];
  for (const part of message.parts) {
    if (part.type === "step-start") {
      steps.push([]);
      continue;
    }
    const name = isToolUIPart(part) ? getToolName(part) : part.type === "source-url" ? "wyszukiwanie" : "";
    const current = steps[steps.length - 1];
    if (name && !current.includes(name)) current.push(name);
  }
  return steps.filter((step) => step.length > 0);
}

// Lista z wyniku narzędzia, np. prognoza na kolejne dni, jako jeden tekst.
function listText(items: unknown[]): string {
  return items
    .map((item) => (item && typeof item === "object" ? Object.values(item).join(" ") : String(item)))
    .join("; ");
}

// Wyniki narzędzi w jednym zdaniu każdy. Zapas na wypadek, gdyby przy limicie zabrakło podsumowania.
function findings(message: AgentMessage): string[] {
  const facts = message.parts.flatMap((part) => {
    if (!isToolUIPart(part) || part.state !== "output-available") return [];
    const name = getToolName(part);
    if (name === "generujObraz" || !part.output || typeof part.output !== "object") return [];
    const fields = Object.entries(part.output)
      .map(([key, value]) => [key, Array.isArray(value) ? listText(value) : value])
      .filter(([key, value]) => !["pobrano", "zrodlo"].includes(key) && ["string", "number"].includes(typeof value))
      .map(([key, value]) => (key === "blad" ? String(value) : `${key}: ${value}`));
    return fields.length > 0 ? [`${name} – ${fields.join(", ")}`] : [];
  });
  return [...new Set(facts)]; // bez powtórek, gdy agent pytał dwa razy o to samo
}

function Picture({ result }: { result: ImageResult }) {
  if (result.error) return <p className="error">{result.error}</p>;
  if (!result.image) return null;
  return (
    <figure className="picture">
      <img src={result.image} alt="Wygenerowany obraz" />
      <figcaption>
        <span className="small">model: {result.model ?? "nieznany"}</span>
        <a className="download" href={result.image} download="obraz.png">
          Pobierz
        </a>
      </figcaption>
    </figure>
  );
}

function Message({ message }: { message: AgentMessage }) {
  const isAssistant = message.role === "assistant";
  const steps = isAssistant ? toolSteps(message) : [];
  const limit = message.metadata?.stoppedAtLimit;
  const sources = groupSources(
    message.parts
      .filter((part) => part.type === "source-url")
      .map(({ url, title, providerMetadata }) => ({
        url,
        tytul: title || url,
        tresc: String(providerMetadata?.openrouter?.content ?? ""),
      })),
  );
  const hasText = message.parts.some((part) => part.type === "text" && part.text.trim());
  const hasContent = hasText || message.parts.some((part) => part.type === "tool-generujObraz");

  return (
    <div className={`message ${message.role}`}>
      {steps.length > 0 && (
        <ol className="labels" aria-label="Kroki agenta">
          {steps.map((names, index) => (
            <li key={index} className="label">
              {index + 1}. {names.map((name) => TOOL_LABELS[name] ?? `🛠️ ${name}`).join(" + ")}
            </li>
          ))}
        </ol>
      )}

      {limit && (
        <p className="limit">
          <strong>Zatrzymałem się po {limit} krokach.</strong> {hasText ? "Oto, co udało się ustalić:" : "Zebrane wyniki:"}
        </p>
      )}
      {limit && !hasText && (
        <ul className="findings">
          {findings(message).map((fact, index) => (
            <li key={index}>{fact}</li>
          ))}
        </ul>
      )}

      {message.parts.map((part, index) => {
        if (part.type === "text") return isAssistant ? <Formatted key={index} text={part.text} /> : <span key={index}>{part.text}</span>;
        if (part.type === "file" && part.mediaType.startsWith("image/")) {
          return <img key={index} className="thumb" src={part.url} alt={part.filename ?? "Wysłane zdjęcie"} />;
        }
        if (part.type === "tool-generujObraz") {
          if (part.state === "output-available") {
            return <Picture key={index} result={part.output as ImageResult} />;
          }
          if (part.state === "output-error") {
            return (
              <p key={index} className="error">
                Nie udało się wygenerować obrazu.
              </p>
            );
          }
          return (
            <p key={index} className="muted">
              Generuję obraz…
            </p>
          );
        }
        return null;
      })}

      {isAssistant && !hasContent && message.metadata?.fetchedAt && !limit && (
        <p className="muted">Nie mam odpowiedzi. Spróbuj zapytać inaczej.</p>
      )}

      <SourceList groups={sources} fetchedAt={message.metadata?.fetchedAt} />

      {isAssistant && message.metadata?.model && <div className="small">model: {message.metadata.model}</div>}
    </div>
  );
}

export default function Chat({
  botName,
  intro,
  imageSuggestions,
  initialMessages,
  loadFailed,
}: {
  botName: string;
  intro: string;
  imageSuggestions: string[];
  initialMessages: AgentMessage[];
  loadFailed: boolean;
}) {
  const places = usePlaces();
  const { messages, sendMessage, status, error } = useChat<AgentMessage>({ transport, messages: initialMessages });
  const [input, setInput] = useState("");
  const [photo, setPhoto] = useState<FileUIPart | null>(null);
  const [photoError, setPhotoError] = useState("");
  const [images, setImages] = useState<GeneratedImage[]>([]);
  const [generating, setGenerating] = useState(false);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [analysisError, setAnalysisError] = useState("");
  const [analyzing, setAnalyzing] = useState(false);
  const [flight, setFlight] = useState<Flight | null>(null);
  const [flightError, setFlightError] = useState("");
  const [locating, setLocating] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);

  // Adres strony wskazuje otwartą rozmowę, więc odświeżenie wczyta właśnie ją.
  const conversationId = conversationOf(messages);
  useEffect(() => {
    if (conversationId) window.history.replaceState(null, "", `/czat?rozmowa=${conversationId}`);
  }, [conversationId]);

  // Gdy coś trwa, blokujemy przyciski, żeby nie wysłać zlecenia dwa razy.
  const busy = status === "submitted" || status === "streaming" || generating || locating !== "";
  const text = input.trim();

  function send(event: React.FormEvent) {
    event.preventDefault();
    if (busy || (!text && !photo)) return;
    sendMessage({ text: text || "Opisz to zdjęcie.", files: photo ? [photo] : undefined });
    setInput("");
    setPhoto(null);
  }

  // Vision: sprawdzamy plik od razu w przeglądarce i zamieniamy go na adres "data:".
  function choosePhoto(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setPhotoError("");
    if (!ALLOWED_IMAGES.includes(file.type)) {
      setPhotoError("Ten plik nie jest zdjęciem. Dodaj plik jpg, png albo webp.");
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setPhotoError("Zdjęcie jest za duże. Limit to 4 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () =>
      setPhoto({ type: "file", mediaType: file.type, filename: file.name, url: String(reader.result) });
    reader.onerror = () => setPhotoError("Nie udało się wczytać zdjęcia.");
    reader.readAsDataURL(file);
  }

  // Klik w miasto: serwer szuka najbliższego lotniska, a agent układa cały wyjazd, zaczynając od lotu.
  // Kolejność i zasady planu są w lib/persona.ts (TRIP_RULES).
  async function planTrip(place: Place) {
    if (busy) return;
    setLocating(place.id);
    setFlight(null);
    setFlightError("");
    const response = await fetch("/api/lotnisko").catch(() => null);
    const data = await response?.json().catch(() => null);
    setLocating("");
    if (!response?.ok || !data) {
      setFlightError(data?.error ?? "Nie udało się znaleźć najbliższego lotniska. Spróbuj ponownie za chwilę.");
      return;
    }
    setFlight({
      city: place.city,
      from: data.name,
      code: data.code,
      km: data.km,
      link: flightLink(data.code, place.airport),
    });
    sendMessage({ text: `Zaplanuj wyjazd: ${data.name} (${data.code}) → ${place.city}. Zacznij od najbliższych lotów.` });
  }

  async function generateImage() {
    if (!text || busy) return;
    setGenerating(true);
    const response = await fetch("/api/image", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: text }),
    }).catch(() => null);
    const data = await response?.json().catch(() => null);
    const result: ImageResult = response?.ok && data ? data : { error: data?.error ?? "Nie udało się wygenerować obrazu." };
    setImages((list) => [...list, { ...result, id: list.length, prompt: text, after: messages.length }]);
    setGenerating(false);
    if (response?.ok) setInput("");
  }

  async function analyze() {
    if (!text) return;
    setAnalyzing(true);
    setAnalysis(null);
    setAnalysisError("");
    const response = await fetch("/api/agent", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode: "analyze", text }),
    }).catch(() => null);
    const data = await response?.json().catch(() => null);
    setAnalyzing(false);
    if (response?.ok && data) setAnalysis(data);
    else setAnalysisError(data?.error ?? "Analiza się nie udała.");
  }

  // Obrazy z przycisku pokazujemy w rozmowie — w miejscu, w którym zostały zamówione.
  function imagesAfter(count: number) {
    return images
      .filter((image) => image.after === count)
      .map((image) => (
        <div key={`image-${image.id}`} className="message assistant">
          <span className="small">Obraz: {image.prompt}</span>
          <Picture result={image} />
        </div>
      ));
  }

  return (
    <div className="card chat">
      <header>
        <h1>
          <Link href="/">{botName}</Link>
        </h1>
        <div className="header-actions">
          <Link className="button-link strong" href="/czat?nowa=1" prefetch={false}>
            Nowa rozmowa
          </Link>
          <Link className="button-link" href="/history" prefetch={false}>
            Historia
          </Link>
          <Link className="button-link" href="/dashboard">
            Dashboard
          </Link>
          <ThemeSwitch />
          <LogoutButton />
        </div>
      </header>

      <section className="cities" aria-label="Zaplanuj wyjazd">
        <p className="muted">Wybierz miasto, a znajdę lot z Twojej okolicy, sprawdzę pogodę i ułożę plan z hotelem i restauracjami.</p>
        <div className="city-list">
          {places.map((place) => (
            <button key={place.id} type="button" className="city" onClick={() => planTrip(place)} disabled={busy}>
              <CityIcon id={place.id} />
              <span>
                {place.city}
                <span className="small">{locating === place.id ? "szukam lotniska…" : place.season}</span>
              </span>
            </button>
          ))}
        </div>
        {flightError && <p className="error">{flightError}</p>}
        {flight && (
          <p className="flight">
            <span>
              Najbliższe lotnisko: {flight.from} ({flight.code}), ok. {flight.km} km od Ciebie.
            </span>
            <a href={flight.link} target="_blank" rel="noreferrer">
              Sprawdź lot do miasta {flight.city} w Google Flights
            </a>
          </p>
        )}
      </section>

      <div className="messages">
        <div className="message assistant">{intro}</div>
        {imagesAfter(0)}
        {messages.map((message, index) => (
          <div key={message.id} className="turn">
            <Message message={message} />
            {imagesAfter(index + 1)}
          </div>
        ))}
        {status === "submitted" && <div className="message assistant muted">Piszę…</div>}
        {generating && <div className="message assistant muted">Generuję obraz…</div>}
        {loadFailed && <p className="error">Nie udało się wczytać zapisanej rozmowy. Odśwież stronę za chwilę.</p>}
        {messages.at(-1)?.metadata?.niezapisana && (
          <p className="error">Baza nie odpowiada, więc ta rozmowa się nie zapisze.</p>
        )}
        {error && <p className="error">Coś poszło nie tak. Spróbuj ponownie.</p>}
      </div>

      {photo && (
        <div className="attachment">
          <img className="thumb" src={photo.url} alt="Wybrane zdjęcie" />
          <span className="small">{photo.filename}</span>
          <button type="button" onClick={() => setPhoto(null)}>
            Usuń
          </button>
        </div>
      )}
      {photoError && <p className="error">{photoError}</p>}

      <form onSubmit={send} className="composer">
        <div className="composer-row">
          <input
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="Napisz wiadomość albo opis obrazu…"
            aria-label="Wiadomość"
          />
          <button type="submit" className="primary" disabled={busy || (!text && !photo)}>
            Wyślij
          </button>
        </div>
        <input
          ref={fileInput}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={choosePhoto}
          hidden
          aria-label="Zdjęcie"
        />
        <div className="hotbar">
          <button type="button" onClick={() => fileInput.current?.click()} disabled={busy}>
            <Icon name="camera" />
            Dodaj zdjęcie
          </button>
          <button
            type="button"
            onClick={generateImage}
            disabled={busy || !text || text.length > MAX_IMAGE_PROMPT}
          >
            <Icon name="picture" />
            {generating ? "Generuję obraz…" : "Wygeneruj obraz"}
          </button>
          <button type="button" onClick={analyze} disabled={analyzing || !text}>
            <Icon name="scroll" />
            {analyzing ? "Analizuję…" : "Analiza JSON"}
          </button>
        </div>
      </form>

      <div className="suggestions">
        <span className="small">Pomysły na obraz:</span>
        {imageSuggestions.map((suggestion) => (
          <button key={suggestion} type="button" className="chip" onClick={() => setInput(suggestion)} disabled={busy}>
            {suggestion}
          </button>
        ))}
      </div>

      {analysisError && <p className="error">{analysisError}</p>}
      {analysis && (
        <section className="analysis">
          <h2>Analiza wiadomości</h2>
          <dl>
            <dt>Kategoria</dt>
            <dd>{analysis.category}</dd>
            <dt>Priorytet</dt>
            <dd>{analysis.priority}</dd>
            <dt>Do sprawdzenia przez człowieka</dt>
            <dd>{analysis.needs_review ? "tak" : "nie"}</dd>
            <dt>Szkic odpowiedzi</dt>
            <dd>{analysis.draft}</dd>
          </dl>
        </section>
      )}
    </div>
  );
}
