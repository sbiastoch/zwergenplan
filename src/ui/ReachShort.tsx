/**
 * Kurze Wegzeit auf Kachel und Anbieterzeile (Plan 0096, E11): „25 Min.“, mit dem Auto mit Symbol, bei „Beides“ zwei
 * Zeiten. Jede Zeit ist ein Segment, das nicht umbricht; dazwischen darf die Zeile brechen. Keine Logik außer den
 * Teilen aus `reachTimes`.
 */
import { Fragment } from "react";
import type { Reach } from "../domain/reach.ts";
import { reachTimes } from "./format.ts";
import { Icon } from "./icons.tsx";

const SPOKEN = { tram: "mit Bus und Bahn ", car: "mit dem Auto " };

export function ReachShort({ reach }: { reach: Reach }) {
  return reachTimes(reach).map(({ by, text }, i) => (
    <Fragment key={by ?? text}>
      {i > 0 && "\u00a0· "}
      <span className="dist">
        {by && (
          <>
            <Icon name={by} size={17} />
            <span className="sr-only">{SPOKEN[by]}</span>
          </>
        )}
        {text}
      </span>
    </Fragment>
  ));
}
