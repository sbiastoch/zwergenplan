/** Belegen die Zeilen einen Platzstand (Plan 0100, N3), rein */
import type { Offer } from "../../../src/domain/schema.ts";
import type { Added } from "./additions.ts";
import { foreignReason, identifies, no, type Proof, type Proven, yes } from "./gap-lines.ts";
import { countedPlaces, statusOfWords } from "./list-status.ts";
import { NUMBER_WORDS } from "./number-words.ts";

type PlacesValue = NonNullable<Added["places"]>["value"];
const ALL_TAKEN = /(?<!\p{L})(?:alle|sämtliche)\s+pl(?:ä|ae)tze\s+(?:\p{L}+\s+){0,3}(?:vergeben|besetzt)/iu;
const FULL = /ausgebucht|belegt|vergeben|warteliste|(?<!\p{L})voll(?!\p{L})/iu;
/** „Ist ein Kurs ausgebucht, kommst du auf die Warteliste“ sagt nichts über einen bestimmten */
const IN_GENERAL = /(?<!\p{L})(?:ist|sind|wenn|falls|sobald|sollte|bei|kann|können|wird|werden)(?!\p{L})/iu;
/** Kennzeichnet die Liste einen anderen Kurs als voll? */
const marksFull = ({ page, lines }: Proof) =>
  page.split("\n").some((l) => !lines.includes(l) && FULL.test(l) && !IN_GENERAL.test(l));
/** Ein Knopf, kein Hinweis: „Anmeldung unter 0911 …“ und „bitte anmelden“ sagen nichts zu den Plätzen */
const BOOKABLE =
  /(?<!\p{L})buch(?:en|bar)|reservieren|warenkorb|^\W*(?:(?:jetzt|online|hier|zur|direkt)\s+)*anmeld(?:en|ung)\W*$/iu;

/** „noch zwei Plätze frei“, „Platz für vier Kinder“ */
const COUNT_WORD = new RegExp(
  String.raw`(?<!\p{L})(${Object.keys(NUMBER_WORDS).join("|")})(?=\s+(?:(?:freie|weitere)[rn]?\s+)?(?:pl(?:ä|a)tz|kind|bab(?:y|ies)|famili|paar))`,
  "giu",
);
const ROOM_FOR = /noch\s+(?:\p{L}+\s+)?platz\s+für\s+(?:weitere\s+)?(\d{1,2})(?!\d)/iu;
/** Spalte oder Feld „frei: 3“ */
const FREE_FIELD = /(?<!\p{L})frei\s*[:=]\s*(\d{1,3})(?![\d.,:/])/iu;
function countIn(raw: string): number | undefined {
  const line = raw.replace(COUNT_WORD, (word) => String(NUMBER_WORDS[word.toLowerCase()] ?? word));
  const field = (ROOM_FOR.exec(line) ?? FREE_FIELD.exec(line))?.[1];
  return field === undefined ? countedPlaces(line) : Number(field);
}

/** „Falls der Kurs ausgebucht ist, führen wir eine Warteliste“, „Ob noch Plätze frei sind, erfahren Sie telefonisch“ */
const CONDITIONAL = /(?<!\p{L})(?:falls|wenn|sobald|ob|sollten?|sofern)(?!\p{L})|^\W*(?:ist|sind)\s/iu;
/** „Pro Kurs sind 8 Plätze verfügbar“, „Jetzt noch einen Platz sichern!“ */
const CAPACITY =
  /(?<!\p{L})(?:pro|je)\s+(?:kurs|gruppe|termin|einheit)|gruppengröße|(?:platz|plätze)\s+(?:zu\s+)?sicher/iu;
/** „max. 10 Plätze“ ist die Größe der Gruppe */
const SIZE = /(?<!\p{L})(?:max|insgesamt|höchstens|bis\s+zu)/iu;
const PLACES_HINT =
  /seat|platz|plätze|frei|verfügbar|avail|capacity|ampel|grün|gelb|(?<!\p{L})rot(?!\p{L})|status|voll/iu;
const withoutGeneral = (line: string) =>
  line
    .split(/(?<=[.!?])\s+/u)
    .filter((s) => !CONDITIONAL.test(s) && !CAPACITY.test(s))
    .join(" ");

/** Platzstand, den eine Zeile nennt; `knopf` ist nur die Möglichkeit zu buchen */
function placesIn(raw: string): PlacesValue | "knopf" | undefined {
  const line = withoutGeneral(raw);
  if (ALL_TAKEN.test(line)) return "ausgebucht";
  const count = countIn(line);
  if (count !== undefined) return count === 0 ? "ausgebucht" : count <= 2 ? "wenige" : "frei";
  const status = statusOfWords(line);
  if (status === "frei" && !/(?:frei|verfügbar)/iu.test(line)) return "knopf";
  if (status !== undefined && status !== "unbekannt" && status !== "ohne-anmeldung") return status;
  return status === undefined && BOOKABLE.test(line) ? "knopf" : undefined;
}

export function provePlaces(offer: Offer, answer: PlacesValue, p: Proof): Proven<PlacesValue> {
  const other = foreignReason(offer, p);
  if (other) return no(other);
  if (!identifies(offer, p)) return no("keine Zeile weist den Kurs aus");
  const said = new Set(p.lines.flatMap((l) => placesIn(l) ?? []));
  // Neben der Belegung sagt der Knopf nichts dazu
  if (said.size > 1) said.delete("knopf");
  const [only, another] = said;
  if (only === undefined) {
    // Ampel, Feld oder Wort, das der Code nicht kennt; ein allgemeiner Satz oder bloßes „Anmeldung“ genügt nicht
    const isHint =
      p.lines.some((l) => PLACES_HINT.test(l)) && p.lines.every((l) => withoutGeneral(l) === l && !SIZE.test(l));
    return isHint ? yes(answer) : no("die Zeilen nennen keine Plätze");
  }
  if (another !== undefined) return no("die Zeilen nennen verschiedene Platzstände");
  if (only !== "knopf") return only === answer ? yes(answer) : no(`die Zeilen sagen „${only}“`);
  if (answer !== "frei") return no("nur ein Buchungsknopf");
  return marksFull(p) ? yes(answer) : no("Buchungsknopf ohne volle Kurse in der Liste");
}
