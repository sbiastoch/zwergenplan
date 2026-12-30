/**
 * Umschalter „Unterwegs mit“ (Plan 0095, E10): Bus & Bahn, Auto oder beides. Eine Komponente für Kind-Sheet,
 * Filter-Sheets und Onboarding; die Wahl hält `useTransit`. Umschalten löst nie einen Request aus.
 */
import type { TravelMode } from "../domain/transit-types.ts";
import { Icon } from "./icons.tsx";
import type { TransitApi } from "./use-transit.ts";

const CHOICES: readonly { travel: TravelMode; label: string; icon?: "tram" | "car" }[] = [
  { travel: "oepnv", label: "Bus & Bahn", icon: "tram" },
  { travel: "auto", label: "Auto", icon: "car" },
  { travel: "beides", label: "Beides" },
];

export function TravelToggle({ transit }: { transit: TransitApi }) {
  return (
    <fieldset className="plain travel">
      <legend className="sr-only">Unterwegs mit</legend>
      <div className="seg">
        {CHOICES.map(({ travel, label, icon }) => (
          <button
            key={travel}
            type="button"
            className="seg-btn"
            aria-pressed={transit.travel === travel}
            onClick={() => transit.setTravel(travel)}
          >
            {icon && <Icon name={icon} size={18} />}
            {label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
