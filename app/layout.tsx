import { Suspense } from "react";
import type { Metadata } from "next";
import { Bricolage_Grotesque, Figtree } from "next/font/google";
import { THEME_SCRIPT } from "@/lib/theme";
import PlacesProvider from "./components/PlacesProvider";
import Scene, { PhotoCredits } from "./components/Scene";
import { randomPlaces } from "@/lib/losowanie";
import "./globals.css";

// Czcionki z polskimi znakami: wyrazista do tytułów i nazw miast, prosta do całej reszty.
const bricolage = Bricolage_Grotesque({
  variable: "--font-title",
  subsets: ["latin", "latin-ext"],
});

const figtree = Figtree({
  variable: "--font-text",
  subsets: ["latin", "latin-ext"],
});

export const metadata: Metadata = {
  title: "Mój chatbot AI",
  description: "Projekt z kursu Agenci AI",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // suppressHydrationWarning: skrypt motywu może dodać data-theme, zanim React przejmie stronę.
    <html lang="pl" className={`${bricolage.variable} ${figtree.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <Suspense fallback={<div className="scene" />}>
          <Scene />
        </Suspense>
        <PlacesProvider places={randomPlaces()}>{children}</PlacesProvider>
        <Suspense>
          <PhotoCredits />
        </Suspense>
      </body>
    </html>
  );
}
