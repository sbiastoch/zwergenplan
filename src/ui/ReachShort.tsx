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
  return reachTimes(reach).map(({ by, text }, i, all) => {
    const more = i < all.length - 1;
    return (
      <Fragment key={by ?? text}>
        {/* eigener Kasten: Vor einem Symbol in `nowrap` bricht WebKit nicht um, die Zeit ragte aus der Kachel */}
        <span className="dist-part">
          <span className="dist">
            {by && (
              <>
                <Icon name={by} size={17} />
                <span className="sr-only">{SPOKEN[by]}</span>
              </>
            )}
            {text}
          </span>
          {more && "\u00a0·"}
        </span>
        {more && " "}
      </Fragment>
    );
  });
}
