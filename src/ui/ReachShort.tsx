/**
 * Kurze Wegzeit auf Kachel und Anbieterzeile: „25 Min.“, mit dem Auto und bei „Beides“ mit Symbol des Verkehrsmittels
 * (Plan 0096, E11). Keine Logik außer den Teilen aus `reachTime`.
 */
import type { Reach } from "../domain/reach.ts";
import { reachTime } from "./format.ts";
import { Icon } from "./icons.tsx";

const SPOKEN = { tram: "mit Bus und Bahn ", car: "mit dem Auto " };

export function ReachShort({ reach }: { reach: Reach }) {
  const { by, text } = reachTime(reach);
  return (
    <span className="dist">
      {by && (
        <>
          <Icon name={by} size={17} />
          <span className="sr-only">{SPOKEN[by]}</span>
        </>
      )}
      {text}
    </span>
  );
}
