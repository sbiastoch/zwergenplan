/**
 * Orte einer Antwort, die nicht in `venues` stehen (Plan 0077, E1 und E2), rein: Aus `place` wird die ID eines Orts,
 * bevor irgendetwas mit der Antwort rechnet. Sonst verschmölzen zwei gleichnamige Gruppen aus zwei Kitas am Hauptort.
 */
import { type KnownReply, knownLabel, newLabel, type ReadAnswer } from "./answer.ts";
import { detailOf, detailsBeside, placeDetails } from "./details.ts";
import { evidencedName, evidencedPlace, isUnstated, type Placement, type StatedPlace } from "./found-places.ts";
import type { PlaceBook } from "./place-book.ts";
import type { Reading } from "./reading.ts";

export async function settlePlaces(
  answer: ReadAnswer,
  reading: Reading,
  details: string,
  book: PlaceBook | undefined,
): Promise<{ answer: ReadAnswer; complaints: string[] }> {
  const complaints: string[] = [];
  if (!book) return { answer, complaints };
  const titles = reading.events.map((e) => e.title);
  const placed = placeDetails(details, { lines: reading.lines, events: [], asked: new Set() });

  const settle = async (
    label: string,
    place: StatedPlace,
    lines: readonly number[],
    url: string,
  ): Promise<Placement> => {
    // Oft nennt die Antwort als Link nur die Liste; dann gilt die Kursseite, die zu seinen Zeilen gehört
    const page = detailOf(details, url) ?? detailsBeside(placed, lines);
    const source = [...lines.map((n) => reading.lines[n - 1]?.text ?? ""), page].join("\n");
    if (isUnstated(place, source)) return { kind: "unklar" };
    const stated = evidencedPlace(place, source);
    if (stated) return book.place(stated);
    complaints.push(
      `${label}: place steht weder in seinen Zeilen noch auf seiner Detailseite; fehlt in lines die Zeile, die den Ort nennt, gehört sie dazu, sonst entfällt place`,
    );
    const name = evidencedName(place, source);
    return { kind: "unklar", ...(name ? { name } : {}) };
  };

  const events: Array<ReadAnswer["events"][number]> = [];
  for (const [i, event] of answer.events.entries()) {
    const { place, ...rest } = event;
    if (!place) {
      events.push(event);
      continue;
    }
    const at = await settle(newLabel(i, rest.fields.title), place, rest.lines, rest.fields.url);
    if (at.kind === "draussen") {
      events.push({ ...rest, isOutside: true });
      continue;
    }
    // Ohne klaren Ort fällt nichts weg (ADR 0057)
    const venueId = at.kind === "unklar" ? book.unclear.add(at.name) : at.venueId;
    events.push({ ...rest, fields: { ...rest.fields, venueId } });
  }

  const known = new Map<number, KnownReply>();
  for (const [index, reply] of answer.known) {
    if (reply.state === "weg" || !reply.place) {
      known.set(index, reply);
      continue;
    }
    const { place, ...rest } = reply;
    // `venueId` zählt neben `place` nicht
    const { venueId: _, ...changes } = rest.changes;
    const url = changes.url ?? reading.events[index]?.url ?? "";
    const at = await settle(knownLabel(index, titles), place, rest.lines, url);
    const old = reading.events[index]?.venueId ?? "";
    if (at.kind === "unklar" && at.name && book.unclear.has(old))
      known.set(index, { ...rest, changes: { ...changes, venueId: book.unclear.add(at.name, old) } });
    else if (at.kind === "ort") known.set(index, { ...rest, changes: { ...changes, venueId: at.venueId } });
    else if (at.kind === "wartet") known.set(index, { ...rest, changes: { ...changes, movingTo: at.venueId } });
    // Ein bekanntes Angebot bleibt, wo es ist, wenn der neue Ort nicht sicher ist
    else known.set(index, { ...rest, changes, ...(at.kind === "draussen" ? { isOutside: true as const } : {}) });
  }
  return { answer: { ...answer, events, known }, complaints };
}
