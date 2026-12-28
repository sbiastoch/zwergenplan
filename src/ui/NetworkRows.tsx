/** Zeilen zu anderen Netzen (Plan 0078, E4, E5): der Rückweg aus einem Besuch und Gemerktes in anderen Städten */
import { useState } from "react";
import { type NetworkId, networkOf, type RegionId, regionList } from "../domain/regions.ts";
import { goHome, HOME_NETWORK, IS_VISIT, NETWORK, unreachable, visit } from "./network.ts";

/** „Du siehst Düsseldorf · Zurück zu Nürnberg und Fürth“, in jedem Tab, auch beim Laden und im Fehlerfall */
export function VisitBar() {
  if (!IS_VISIT) return null;
  return (
    <p className="network-row visit">
      <span>
        Du siehst <b>{regionList(NETWORK)}</b>
      </span>
      <button type="button" className="linkbtn" onClick={goHome}>
        Zurück zu {regionList(HOME_NETWORK)}
      </button>
    </p>
  );
}

/** Ein Tipp beginnt den Besuch; vorher lädt nichts (Privatsphäre). Ohne Zahl: Abgelaufenes erkennt erst die Datei */
export function ForeignRows({
  networks,
  what,
  query,
}: {
  networks: readonly NetworkId[];
  /** „Gemerktes“, „Deine Anbieter“ */
  what: string;
  /** Ansicht dort */
  query: string;
}) {
  const [state, setState] = useState<{ network: NetworkId; failed: boolean }>();
  return networks.map((network) => {
    const mine = state?.network === network ? state : undefined;
    return (
      <div key={network} className="network-row">
        <button
          type="button"
          className="linkbtn"
          aria-busy={mine?.failed === false}
          onClick={() => {
            setState({ network, failed: false });
            void visit(network, query).then((ok) => {
              if (!ok) setState({ network, failed: true });
            });
          }}
        >
          {what} in {regionList(network)}
        </button>
        <span aria-live="polite">{mine?.failed && unreachable(network)}</span>
      </div>
    );
  });
}

/** Stand eines Stadtwechsels unter der Auswahl (Onboarding und Kind-Sheet) */
export function SwitchHint({ city, state }: { city: RegionId; state: "laedt" | "fehler" | undefined }) {
  return (
    <div aria-live="polite">
      {state && (
        <p className={state === "fehler" ? "hint bad" : "hint"}>
          {state === "fehler" ? unreachable(networkOf(city)) : "Lade die Angebote …"}
        </p>
      )}
    </div>
  );
}
