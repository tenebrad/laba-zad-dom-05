import { isIP } from "node:net";
import { fetchJson } from "@/lib/narzedzia";

// Szuka lotniska najbliższego osobie, która korzysta z aplikacji.
// Położenie jest przybliżone, bo pochodzi z adresu IP. Nigdzie go nie zapisujemy.

type Airport = { code: string; name: string; lat: number; lon: number };

const row = (code: string, name: string, lat: number, lon: number): Airport => ({ code, name, lat, lon });

// Polskie lotniska pasażerskie oraz największe w Europie i na świecie.
const AIRPORTS: Airport[] = [
  row("WAW", "Warszawa-Chopin", 52.166, 20.967),
  row("WMI", "Warszawa-Modlin", 52.451, 20.652),
  row("KRK", "Kraków", 50.078, 19.785),
  row("KTW", "Katowice", 50.474, 19.08),
  row("GDN", "Gdańsk", 54.378, 18.466),
  row("WRO", "Wrocław", 51.103, 16.886),
  row("POZ", "Poznań", 52.421, 16.826),
  row("RZE", "Rzeszów", 50.11, 22.019),
  row("SZZ", "Szczecin", 53.585, 14.902),
  row("LUZ", "Lublin", 51.24, 22.714),
  row("LCJ", "Łódź", 51.722, 19.398),
  row("BZG", "Bydgoszcz", 53.097, 17.978),
  row("SZY", "Olsztyn-Mazury", 53.482, 20.938),
  row("BER", "Berlin", 52.362, 13.501),
  row("PRG", "Praga", 50.101, 14.26),
  row("VIE", "Wiedeń", 48.11, 16.57),
  row("BUD", "Budapeszt", 47.437, 19.256),
  row("VNO", "Wilno", 54.634, 25.286),
  row("RIX", "Ryga", 56.924, 23.971),
  row("CPH", "Kopenhaga", 55.618, 12.656),
  row("ARN", "Sztokholm-Arlanda", 59.652, 17.919),
  row("OSL", "Oslo", 60.194, 11.1),
  row("HEL", "Helsinki", 60.317, 24.963),
  row("HAM", "Hamburg", 53.63, 9.988),
  row("MUC", "Monachium", 48.354, 11.786),
  row("FRA", "Frankfurt", 50.033, 8.57),
  row("DUS", "Düsseldorf", 51.289, 6.767),
  row("AMS", "Amsterdam", 52.309, 4.764),
  row("BRU", "Bruksela", 50.901, 4.484),
  row("CDG", "Paryż-Charles de Gaulle", 49.01, 2.548),
  row("LHR", "Londyn-Heathrow", 51.47, -0.454),
  row("MAN", "Manchester", 53.354, -2.275),
  row("EDI", "Edynburg", 55.95, -3.373),
  row("DUB", "Dublin", 53.421, -6.27),
  row("ZRH", "Zurych", 47.465, 8.549),
  row("MXP", "Mediolan-Malpensa", 45.631, 8.728),
  row("FCO", "Rzym-Fiumicino", 41.8, 12.239),
  row("BCN", "Barcelona", 41.297, 2.078),
  row("MAD", "Madryt", 40.472, -3.561),
  row("LIS", "Lizbona", 38.774, -9.134),
  row("ATH", "Ateny", 37.936, 23.944),
  row("OTP", "Bukareszt", 44.572, 26.102),
  row("SOF", "Sofia", 42.697, 23.411),
  row("IST", "Stambuł", 41.275, 28.752),
  row("DXB", "Dubaj", 25.253, 55.365),
  row("DEL", "Delhi", 28.566, 77.103),
  row("SIN", "Singapur", 1.35, 103.994),
  row("BKK", "Bangkok", 13.681, 100.747),
  row("HKG", "Hongkong", 22.309, 113.915),
  row("ICN", "Seul", 37.463, 126.44),
  row("HND", "Tokio-Haneda", 35.552, 139.78),
  row("KIX", "Osaka-Kansai", 34.427, 135.244),
  row("SYD", "Sydney", -33.946, 151.177),
  row("JNB", "Johannesburg", -26.139, 28.246),
  row("CAI", "Kair", 30.122, 31.406),
  row("GRU", "São Paulo", -23.432, -46.469),
  row("MEX", "Meksyk", 19.436, -99.072),
  row("JFK", "Nowy Jork-JFK", 40.64, -73.779),
  row("BOS", "Boston", 42.364, -71.005),
  row("IAD", "Waszyngton-Dulles", 38.944, -77.456),
  row("ATL", "Atlanta", 33.637, -84.428),
  row("MIA", "Miami", 25.793, -80.291),
  row("ORD", "Chicago", 41.979, -87.905),
  row("DFW", "Dallas", 32.897, -97.038),
  row("DEN", "Denver", 39.862, -104.673),
  row("LAX", "Los Angeles", 33.943, -118.408),
  row("SFO", "San Francisco", 37.619, -122.375),
  row("SEA", "Seattle", 47.449, -122.309),
  row("YYZ", "Toronto", 43.677, -79.631),
];

type Point = { lat: number; lon: number };

function distanceKm(a: Point, b: Point): number {
  const rad = Math.PI / 180;
  const h =
    Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

function toPoint(lat: unknown, lon: unknown): Point | null {
  if (lat == null || lon == null || lat === "" || lon === "") return null;
  const point = { lat: Number(lat), lon: Number(lon) };
  return Number.isFinite(point.lat) && Number.isFinite(point.lon) ? point : null;
}

// Adresy z sieci domowej i z własnego komputera nic nie mówią o położeniu.
const PRIVATE_IP = /^(::1$|::ffff:|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|f[cd]|fe80:)/i;

async function locate(headers: Headers, signal: AbortSignal): Promise<Point | null> {
  // Na Vercel położenie jest gotowe w nagłówkach, bez pytania innych serwisów.
  const fromVercel = toPoint(headers.get("x-vercel-ip-latitude"), headers.get("x-vercel-ip-longitude"));
  if (fromVercel) return fromVercel;

  // Lokalnie pytamy serwis o adres IP. Bez podanego adresu sprawdza on ten, z którego przyszło pytanie.
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "";
  const ip = isIP(forwarded) && !PRIVATE_IP.test(forwarded) ? forwarded : "";

  type Location = { success?: boolean; latitude?: number; longitude?: number };
  const first = await fetchJson<Location>(`https://ipwho.is/${ip}?fields=success,latitude,longitude`, signal);
  const point = first.data?.success ? toPoint(first.data.latitude, first.data.longitude) : null;
  if (point) return point;
  const second = await fetchJson<Location>(`https://ipapi.co/${ip ? `${ip}/` : ""}json/`, signal);
  return toPoint(second.data?.latitude, second.data?.longitude);
}

export async function nearestAirport(headers: Headers, signal: AbortSignal) {
  const point = await locate(headers, signal);
  if (!point) return null;
  const [nearest] = AIRPORTS.map((airport) => ({ ...airport, km: distanceKm(point, airport) })).sort(
    (a, b) => a.km - b.km,
  );
  return { code: nearest.code, name: nearest.name, km: Math.round(nearest.km) };
}
