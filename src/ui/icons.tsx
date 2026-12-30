/** Strich-Icons und Kategorieformen (Pfade aus docs/design/stickerheft-mockup.html). Immer dekorativ. */

import type { Category } from "../domain/topics.ts";
import { CATEGORY_UI } from "./categories.ts";

const PATHS = {
  check: "m5 12 5 5 9-10",
  heart: "M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z",
  // Herz „vorgemerkt“ (Plan 0057, E2): derselbe Umriss, die untere Hälfte gefüllt (`extra`)
  heartHalf: "M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20z",
  bell: "M6.5 16v-5a5.5 5.5 0 0 1 11 0v5l1.8 2H4.7zM10 20.5a2 2 0 0 0 4 0",
  back: "m15 5-7 7 7 7",
  next: "m9 5 7 7-7 7",
  down: "m6 9 6 6 6-6",
  // Liste im Ausschnitt fährt von unten herein (Plan 0059, Nachtrag 1)
  up: "m6 15 6-6 6 6",
  sliders: "M4 7h9M18 7h2M4 17h3M12 17h8",
  compass: "m15.5 8.5-2 5-5 2 2-5z",
  calendar: "M3.5 10h17M8 3v4M16 3v4",
  calendarPlus: "M3.5 10h17M8 3v4M16 3v4M12 13v5M9.5 15.5h5",
  external: "M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
  // Kasten mit Pfeil nach oben (Plan 0026, E6): kennen Android und iOS als „Teilen“
  share: "M12 3v12M8 7l4-4 4 4M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7",
  // Navigationspfeil (Plan 0019, E5): Route in Google Maps
  route: "m4 11 16-7-7 16-2-7z",
  // Verkehrsmittel der Wegzeit (Plan 0096, E10)
  tram: "M7 4h10a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM5 11h14M8.5 14h.01M15.5 14h.01M8 17l-2 3M16 17l2 3",
  car: "M4 12.5 6 7.2A2 2 0 0 1 7.9 6h8.2A2 2 0 0 1 18 7.2l2 5.3M3.5 12.5h17V17h-17zM6 17v2M18 17v2M7 14.8h.01M17 14.8h.01",
  face: "M9 15.5c1.6 1.4 4.4 1.4 6 0M9.5 11.5h.01M14.5 11.5h.01M12 5c-.8-1.6.6-2.8 2-2",
  search: "m20 20-4.5-4.5",
  // Warndreieck: Hinweis bei abgeschaltetem Altersfilter (Plan 0021, E3)
  alert: "M12 4 2.8 19.5h18.4zM12 10v4.5M12 17v.01",
  swing: "M4 18c3-6 13-6 16 0M7 10a5 5 0 0 1 10 0",
  // zwei gegenläufige Pfeile: Sortierung der Liste (Plan 0043, E4)
  sort: "M8 4v16M4 8l4-4 4 4M16 20V4M12 16l4 4 4-4",
  // vier Ecken nach außen bzw. innen (Plan 0059, E3): Karte groß und wieder klein
  expand: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  shrink: "M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5",
  // Laden mit Markise über der Tür (Plan 0010, E2): Tab „Anbieter“ und Knopf im Detail
  store:
    "M3.5 8 5 4h14l1.5 4M3.5 8a2.1 2.1 0 0 0 4.25 0 2.1 2.1 0 0 0 4.25 0 2.1 2.1 0 0 0 4.25 0 2.1 2.1 0 0 0 4.25 0M5 10.5V20h14v-9.5M10 20v-5h4v5",
} as const;

export type IconName = keyof typeof PATHS;

/** Zusatzformen, die nicht als einzelner Pfad gehen */
function extra(name: IconName) {
  switch (name) {
    case "heartHalf":
      // untere Hälfte des Herz-Umrisses bis y = 12,6, als eigener Pfad statt clipPath (keine IDs im Dokument)
      return <path fill="currentColor" d="M5.1 12.6C6.87 16.85 12 20 12 20s5.13-3.15 6.9-7.4z" />;
    case "sliders":
      return (
        <>
          <circle cx="15.5" cy="7" r="2.5" />
          <circle cx="9.5" cy="17" r="2.5" />
        </>
      );
    case "compass":
      return <circle cx="12" cy="12" r="9" />;
    case "calendar":
    case "calendarPlus":
      return <rect x="3.5" y="5" width="17" height="15" rx="3" />;
    case "face":
      return <circle cx="12" cy="13" r="8" />;
    case "search":
      return <circle cx="11" cy="11" r="6" />;
    default:
      return null;
  }
}

export function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
  return (
    <svg className="ic" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      {extra(name)}
      <path d={PATHS[name]} />
    </svg>
  );
}

/** Kategorieform; `ink` = dunkel auf Kategoriefarbe, sonst in Kategoriefarbe (braucht `.k-…` am Vorfahren). */
export function Shape({ category, size, ink = true }: { category: Category; size?: number; ink?: boolean }) {
  return (
    <svg className="mini" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path className={ink ? "shape-ink" : "shape"} d={CATEGORY_UI[category].shape} />
    </svg>
  );
}

/** Logo: Sticker mit Zipfelmütze */
export function Logo() {
  return (
    <svg className="mark" width="34" height="34" viewBox="0 0 34 34" aria-hidden="true">
      <circle className="base" cx="17" cy="17" r="14.5" />
      <path className="hat" d="M9 24 17 7l8 17z" />
      <circle className="pom" cx="17" cy="7.5" r="2.6" />
    </svg>
  );
}
