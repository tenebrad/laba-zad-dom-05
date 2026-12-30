"use client";

import { createContext, use, type ReactNode } from "react";
import type { Place } from "@/lib/miejsca";

// Przekazuje czatowi te same wylosowane miasta, które widać w tle.
// Losuje je układ strony, więc po powrocie z dashboardu tło i ikony nadal do siebie pasują.
const PlacesContext = createContext<Promise<Place[]> | null>(null);

export default function PlacesProvider({ places, children }: { places: Promise<Place[]>; children: ReactNode }) {
  return <PlacesContext value={places}>{children}</PlacesContext>;
}

export function usePlaces(): Place[] {
  const places = use(PlacesContext);
  if (!places) throw new Error("usePlaces działa tylko wewnątrz PlacesProvider");
  return use(places);
}
