/**
 * Route in Google Maps und andere Wege (Plan 0019). `routeLink` und `RouteHint` für Detail, Anbieter- und Orts-Sheet
 * (E5): Ziel ist nur die Adresse (`mapsDirectionsUrl`), nie der Startpunkt, kein Referrer (E3). `WhereTile` ist die
 * Kachel „Wo“ im Detail: Gibt es andere Wege, öffnet sie das Sheet „Wege ab …“ mit dem Knopf nach Google Maps
 * (Nutzerwunsch nach der Umsetzung, E10), sonst führt sie direkt zu Google Maps.
 */
import { Fragment, type ReactNode, useId, useState } from "react";
import { mapsDirectionsUrl, type RouteMode, routeMode } from "../domain/maps-link.ts";
import type { Origin, Reach } from "../domain/reach.ts";
import type { TravelMode } from "../domain/transit-types.ts";
import { Dialog } from "./Dialog.tsx";
import { type WayRow, wayParts } from "./format.ts";
import { Icon } from "./icons.tsx";
import { LineChain } from "./ReachLong.tsx";
import { NO_TOAST } from "./Toast.tsx";

/** Attribute eines Routen-Links: neuer Tab bzw. die Maps-App, ohne Referrer (E3) */
export function routeLink(address: string, mode: RouteMode): { href: string; target: string; rel: string } {
  return { href: mapsDirectionsUrl(address, mode), target: "_blank", rel: "noopener noreferrer" };
}

/** Letzte Zeile jeder Routen-Kachel: zeigt, dass sie antippbar ist und wohin sie führt */
export function RouteHint({
  text = "Route in Google Maps",
  icon = "route",
}: {
  text?: string;
  icon?: "route" | "external";
}) {
  return (
    <span className="route-hint">
      <Icon name={icon} size={18} />
      {text}
    </span>
  );
}

/** Kachel „Wo“ im Detail (E5, E10): Knopf mit Sheet „Wege ab …“, wenn es andere Wege gibt, sonst Link nach Maps */
export function WhereTile({
  reach,
  origin,
  address,
  travel,
  children,
}: {
  /** gewähltes Verkehrsmittel (Plan 0095, E14) */
  travel: TravelMode;
  reach: Reach | undefined;
  origin: Origin | undefined;
  address: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const capId = useId();
  const parts = reach && origin ? wayParts(reach, origin) : undefined;
  if (!parts) {
    return (
      <a className="label full route" {...routeLink(address, routeMode(travel, reach))}>
        {children}
        <RouteHint />
      </a>
    );
  }
  const { title, rows, reason, car } = parts;
  const close = () => setOpen(false);
  return (
    <>
      <button type="button" className="label full route" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {children}
        <RouteHint text={`${rows.length + (car ? 1 : 0)} Wege & Route in Google Maps`} />
      </button>
      <Dialog open={open} onClose={close} label={title} className="sheet" toast={NO_TOAST}>
        <div className="sheet-body">
          {/* biome-ignore lint/a11y/noNoninteractiveTabindex: Bei großer Schrift scrollt die Liste, ohne selbst ein Bedienelement zu enthalten; ohne Fokus erreicht die Tastatur sie nicht (axe scrollable-region-focusable, WCAG 2.1.1). */}
          <section className="sheet-scroll ways" tabIndex={0} aria-label={title}>
            <div className="grab" />
            <h2>{title}</h2>
            {car && <h3>Mit Bus & Bahn</h3>}
            <WayList rows={rows} />
            {reason && <p className="ways-note">{reason}</p>}
            {car && (
              <>
                <h3>Mit dem Auto</h3>
                <WayList rows={[car]} />
              </>
            )}
            <p className="ways-note">
              {car
                ? "Bus & Bahn laut Fahrplan, Di vormittags. Auto geschätzt für einen Vormittag, ohne aktuelle Staus."
                : "Laut Fahrplan, Di vormittags. Live und mit Echtzeit in Google Maps."}
            </p>
          </section>
          <div className="sheetfoot">
            {car ? (
              // Google Maps kennt je Link nur ein Verkehrsmittel (Plan 0095, E13)
              <>
                <p className="small maps-cap" id={capId}>
                  In Google Maps navigieren
                </p>
                <a className="btn primary" aria-describedby={capId} {...routeLink(address, "oepnv")}>
                  <Icon name="tram" size={20} />
                  Bus & Bahn
                </a>
                <a className="btn primary" aria-describedby={capId} {...routeLink(address, "auto")}>
                  <Icon name="car" size={20} />
                  Auto
                </a>
              </>
            ) : (
              <a className="btn primary wide" {...routeLink(address, "oepnv")}>
                <Icon name="route" size={20} />
                In Google Maps navigieren
              </a>
            )}
            <button type="button" className="btn wide" onClick={close}>
              Schließen
            </button>
          </div>
        </div>
      </Dialog>
    </>
  );
}

/** Wege als Liste: Minuten, Linien, Zusätze; jeder Teil ein Segment, das nicht umbricht (Plan 0019, E6) */
function WayList({ rows }: { rows: readonly WayRow[] }) {
  return (
    <ol>
      {rows.map((row) => (
        <li key={[row.minutes, ...(row.lines ?? []), ...row.extra].join("|")}>
          <b className="way-seg">{row.minutes}</b>
          {row.lines && (
            <>
              <Dot />
              <span className="way-seg">
                <LineChain lines={row.lines} />
              </span>
            </>
          )}
          {row.extra.map((text) => (
            <Fragment key={text}>
              <Dot />
              <span className="way-seg">{text}</span>
            </Fragment>
          ))}
          {row.main && (
            <>
              {" "}
              <span className="way-tag">Vorschlag</span>
            </>
          )}
        </li>
      ))}
    </ol>
  );
}

/**
 * Kachel „Wo“ ohne Lage (Plan 0086, E5): führt zur Seite des Angebots, nie zu einer Route. „Weberstraße 5“ ohne Stadt
 * fände Google Maps womöglich in einer anderen.
 */
export function OpenWhereTile({ url, name, address }: { url: string; name: string; address: string | undefined }) {
  return (
    <a className="label full route" href={url} target="_blank" rel="noopener">
      <span className="cap">Wo</span>
      <b>{name}</b>
      {address && <span>{address}</span>}
      <span>Genaue Lage unbekannt, bitte beim Anbieter nachsehen</span>
      <RouteHint icon="external" text="Angebot beim Anbieter öffnen" />
    </a>
  );
}

/** Trenner zwischen den Segmenten: sichtbar „·“, vorgelesen als Komma (Review 3, N6) */
function Dot() {
  return (
    <>
      <span className="dot" aria-hidden="true">
        {" · "}
      </span>
      <span className="sr-only">, </span>
    </>
  );
}
