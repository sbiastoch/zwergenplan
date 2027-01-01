/**
 * Orte einer Antwort, die nicht in `venues` stehen (Plan 0077, E1 und E2), rein: Aus `place` wird die ID eines Orts,
 * bevor irgendetwas mit der Antwort rechnet. Sonst verschmölzen zwei gleichnamige Gruppen aus zwei Kitas am Hauptort.
 * Ist er nicht belegt, steht das als `placeDoubt` am Angebot.
 */
import type { KnownReply, ReadAnswer } from "./answer.ts";
import { detailOf, detailsBeside, placeDetails } from "./details.ts";
import { evidencedName, evidencedPlace, isUnstated, type Placement, type StatedPlace } from "./found-places.ts";
import type { PlaceBook } from "./place-book.ts";
import type { Reading } from "./reading.ts";

export async function settlePlaces(
  answer: ReadAnswer,
  reading: Reading,
  details: string,
  book: PlaceBook | undefined,
): Promise<ReadAnswer> {
  if (!book) return answer;
  const placed = placeDetails(details, { lines: reading.lines, events: [], asked: new Set() });

  const settle = async (
    place: StatedPlace,
    lines: readonly number[],
    url: string,
  ): Promise<{ at: Placement; doubt?: { placeDoubt: string } }> => {
    // Oft nennt die Antwort als Link nur die Liste; dann gilt die Kursseite, die zu seinen Zeilen gehört
    const page = detailOf(details, url) ?? detailsBeside(placed, lines);
    const source = [...lines.map((n) => reading.lines[n - 1]?.text ?? ""), page].join("\n");
    if (isUnstated(place, source)) return { at: { kind: "unklar" } };
    const stated = evidencedPlace(place, source);
    if (stated) return { at: await book.place(stated) };
    const name = evidencedName(place, source);
    const placeDoubt =
      "place steht weder in seinen Zeilen noch auf seiner Detailseite; fehlt in lines die Zeile, die den Ort nennt, gehört sie dazu, sonst entfällt place";
    return { at: { kind: "unklar", ...(name ? { name } : {}) }, doubt: { placeDoubt } };
  };

  const events: Array<ReadAnswer["events"][number]> = [];
  for (const event of answer.events) {
    const { place, ...rest } = event;
    if (!place) {
      events.push(event);
      continue;
    }
    const { at, doubt } = await settle(place, rest.lines, rest.fields.url);
    if (at.kind === "draussen") {
      events.push({ ...rest, isOutside: true });
      continue;
    }
    // Ohne klaren Ort fällt nichts weg (ADR 0057)
    const venueId = at.kind === "unklar" ? book.unclear.add(at.name) : at.venueId;
    events.push({ ...rest, ...doubt, fields: { ...rest.fields, venueId } });
  }

  const known = new Map<number, KnownReply>();
  for (const [index, reply] of answer.known) {
    if (reply.state === "weg" || !reply.place) {
      known.set(index, reply);
      continue;
    }
    const { place, ...said } = reply;
    // `venueId` zählt neben `place` nicht
    const { venueId: _, ...changes } = said.changes;
    const url = changes.url ?? reading.events[index]?.url ?? "";
    const { at, doubt } = await settle(place, said.lines, url);
    const rest = { ...said, ...doubt };
    const old = reading.events[index]?.venueId ?? "";
    if (at.kind === "unklar" && at.name && book.unclear.has(old))
      known.set(index, { ...rest, changes: { ...changes, venueId: book.unclear.add(at.name, old) } });
    else if (at.kind === "ort") known.set(index, { ...rest, changes: { ...changes, venueId: at.venueId } });
    else if (at.kind === "wartet") known.set(index, { ...rest, changes: { ...changes, movingTo: at.venueId } });
    // Ein bekanntes Angebot bleibt, wo es ist, wenn der neue Ort nicht sicher ist
    else known.set(index, { ...rest, changes, ...(at.kind === "draussen" ? { isOutside: true as const } : {}) });
  }
  return { ...answer, events, known };
}
