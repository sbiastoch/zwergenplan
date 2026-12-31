/**
 * Belegen die Zeilen einen Preis (Plan 0100, N3 und N7), rein: Jeder Betrag der Antwort steht dort als Geld, und ein
 * Betrag für Mitglieder ist als solcher erkannt.
 */
import type { Offer } from "../../../src/domain/schema.ts";
import { berlinIsoDate } from "../../../src/domain/time.ts";
import { type Added, MAX_PRICE } from "./additions.ts";
import { foreignReason, no, type Proof, type Proven, statesNumbers, yes } from "./gap-lines.ts";
import { withoutContacts } from "./raw.ts";
import { nearestDate, statedDays } from "./text-dates.ts";
import { amounts } from "./wording.ts";

const NUM = String.raw`(?:\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?|\d+(?:[.,]\d{1,2})?)(?![\d]|[.,:]\d)`;
const EURO = String.raw`(?:€|euro?(?!\p{L}))`;
/** Zahl davor oder „45,-“: „120/80 €“, „90 bis 120 €“ */
const BEFORE_EURO = new RegExp(
  String.raw`(?<![\d.,:])(?:(${NUM})(?:,[-–—]+)?\s*(?:[-–—/]|bis|und|oder)\s*)?(${NUM})(?:\s*,\s?[-–—]+(?:\s*${EURO})?|\s*${EURO})`,
  "giu",
);
/** „€ 95“; in „120 € 90 Minuten“ gehört das Zeichen zur Zahl davor */
const AFTER_EURO = new RegExp(
  String.raw`(?<!\d\s*|[-–—]\s*)(?<!\p{L})${EURO}\s*(${NUM})(?:(?:,[-–—]+)?\s*(?:[-–—/]|bis)\s*(${NUM}))?`,
  "giu",
);
/** Betrag in Cent in einem Datenfeld: `"price": 14850` */
const CENTS = /"(?:\w*price\w*|\w*cents?)"\s*:\s*(\d{3,})(?![\d.,]\d)/giu;
const PRICE_WORD = /preis|gebühr|kosten|kostet|beitrag|entgelt|eintritt|teilnahme(?!\p{L})/iu;
/** Auch Felder in Daten; „Preis auf Anfrage“ nennt keinen */
const PRICE_HINT =
  /^(?![\s\S]*auf\s+anfrage)[\s\S]*(?:preis|gebühr|kosten|beitrag|entgelt|tarif|price|cost|fee|amount)/iu;
const AFTER_WORD = new RegExp(
  String.raw`(?:${PRICE_WORD.source})\p{L}*[^\d\n|]{0,25}(${NUM})(?!\s*[-–—/.:]\s*\d)`,
  "giu",
);
const BARE = new RegExp(String.raw`^\s*(${NUM})\s*$`, "u");
/** „8 Treffen“, „90 Minuten“, „10er“, „2.“: Zahlen mit Maß sind kein Geld */
const COUNTED =
  /\d+(?:[.,]\d+)?\s*(?:-|–)?\s*(?:min|std|stund|treff|termin|einheit|einh|x(?!\p{L})|×|mal(?!\p{L})|woch|monat|jahr|jähr|tag|uhr|kind|person|pl(?:ä|a)tz|famil|paar|er(?!\p{L})|%|prozent|\.(?!\d))/giu;

const eurosOf = (text: string) => Number(text.replace(/\.(?=\d{3}(?!\d))/gu, "").replace(",", "."));

/** Alle Beträge, die als Geld dastehen */
function moneyIn(lines: readonly string[]): Set<number> {
  const out = new Set<number>();
  const add = (...found: Array<string | undefined>) => {
    for (const n of found) if (n !== undefined && eurosOf(n) > 0) out.add(eurosOf(n));
  };
  lines.forEach((line, i) => {
    const before = out.size;
    for (const [, cents = ""] of line.matchAll(CENTS)) out.add(Number(cents) / 100);
    for (const [, a, b] of line.matchAll(BEFORE_EURO)) add(a, b);
    for (const [, a, b] of line.matchAll(AFTER_EURO)) add(a, b);
    if (out.size > before) return;
    // Ohne Eurozeichen zählt eine Zahl nur hinter einem Preiswort, in der Preisspalte oder unter ihrer Überschrift
    for (const [, n] of line.replace(COUNTED, " ").matchAll(AFTER_WORD)) add(n);
    const cells = line.split("|");
    const above = lines.slice(0, i).findLast((l) => l.split("|").length === cells.length && PRICE_WORD.test(l));
    if (above === undefined || (cells.length === 1 && above !== lines[i - 1])) return;
    above.split("|").forEach((title, k) => {
      if (PRICE_WORD.test(title)) add(BARE.exec(cells[k] ?? "")?.[1]);
    });
  });
  return out;
}

const INSURANCE = /kranken(?:kasse|versicherung)|kassenleistung|gesetzlichen?\s+kasse/iu;
const COVERS =
  /übern[aio]mm|übernehmen|bezahl|zahl(?:t|en)|(?<!\p{L})tr(?:ä|a)g|getragen|abgerechnet|rechne|kassenleistung/iu;
const DENIES =
  /(?<!\p{L})(?:kein|nicht|ohne|privat|teilweise|teil(?!\p{L})|anteil|zuschuss|bezuschusst|erstatt|zurück|rückerstatt|bis\s+zu|viele|einige|manche|eventuell|ggf|gegebenenfalls|selbstzahl|antrag|bescheinigung|einreichen)|%|prozent/iu;
/** So steht es in der App, immer gleich: der Wortlaut des Anbieters wechselt */
export const PAID_BY_INSURANCE = "von der Krankenkasse bezahlt";

/** „Keine Mitgliedschaft nötig“ */
const NO_MEMBERSHIP = /(?<!\p{L})(?:kein|unabhängig\s+von)\p{L}*\s+(?:\p{L}+\s+)?(?:vereins)?mitgliedschaft\p{L}*/giu;
const MEMBER = /mitglied|vereinsbeitr|beitragsordnung/iu;
/** „Unsere Beiträge“ oder „Aufnahmeantrag“ über der Seite: Ob es die des Vereins sind, sagt die Seite als Ganzes */
const FEE_PAGE = /(?<!\p{L})(?:beitr(?:ag|äge)|aufnahmeantrag|beitrittserklärung)/iu;
/** Beiträge ohne Mitgliedschaft */
const OWN_FEE = /(?:unkosten|kosten|kurs|teilnahme|teilnehmer|zusatz)(?:beitr|gebühr)/iu;
/** „Eine eigene Kursgebühr fällt nicht an“ */
const hasOwnFee = (text: string) =>
  text
    .split(/[.;!]\s|\n/u)
    .some((s) => OWN_FEE.test(s) && (/\d/u.test(s) || !/(?<!\p{L})(?:kein|nicht|ohne|entfäll)/iu.test(s)));
/** Daneben steht der Preis für alle anderen; er gilt */
const FOR_OTHERS = /nicht-?\s?(?:vereins)?mitglied|ohne\s+(?:vereins)?mitgliedschaft|(?<!\p{L})(?:gäste|externe)/iu;

type Label = "mitglieder" | "andere" | undefined;
interface Clause {
  label: Label;
  money: Set<number>;
  line: number;
}
const labelOf = (text: string): Label => {
  const isForOthers = FOR_OTHERS.test(text);
  const isForMembers = MEMBER.test(text.replace(/(?:nicht-?\s?|ohne\s+)(?:vereins)?mitglied\p{L}*/giu, " "));
  return isForOthers === isForMembers ? undefined : isForOthers ? "andere" : "mitglieder";
};

/** Die Teile eines Textes, je mit seinen Beträgen und wem sie gelten: „90 € (Nichtmitglieder), 80 € (Mitglieder)“ */
function clausesOf(lines: readonly string[]): Clause[] {
  const out = lines.flatMap((text, line) =>
    text
      .split(/[;|]|,(?![\d–—-])|\s\/\s/u)
      .flatMap((part) => {
        if (moneyIn([part]).size < 2 || !MEMBER.test(part)) return [part];
        // „Mitglieder 48 € Nichtmitglieder 63 €“ oder „48 € Mitglieder 63 € Nichtmitglieder“
        return /^\s*(?:€|\d)/u.test(part) ? part.split(/(?=(?<![\d.,])\d)/u) : part.split(/(?<=€)/u);
      })
      .map((part): Clause => ({ label: labelOf(part), money: moneyIn([part]), line })),
  );
  // „Mitglieder“ steht für sich in der Zeile davor. Wechseln sich beide nicht ab, bleibt offen, was zusammengehört
  const alone = out.map((c) => c.label !== undefined && c.money.size === 0);
  const bare = out.map((c) => c.label === undefined && c.money.size > 0);
  const isPaired = alone.every((is, i) => !is || (bare[i + 1] === true && bare[i + 2] !== true));
  return isPaired ? out.map((c, i) => (bare[i] && alone[i - 1] ? { ...c, label: out[i - 1]?.label } : c)) : out;
}

/** Ist der Betrag ein Mitgliedsbeitrag? `undefined`, wenn die Seite es offenlässt; ein Text sagt, was nicht passt */
function membershipOf(
  asked: ReadonlySet<number>,
  price: string,
  isFee: boolean,
  p: Proof,
): boolean | string | undefined {
  const lines = p.lines.map((l) => l.replace(NO_MEMBERSHIP, " "));
  const text = lines.join("\n");
  const clauses = clausesOf(lines);
  const own = clauses.filter((c) => [...c.money].some((n) => asked.has(n)));
  const forMembers = own.filter((c) => c.label === "mitglieder");
  const forAll = clauses.filter((c) => c.money.size > 0 && c.label !== "mitglieder");
  if (!isFee && MEMBER.test(text)) {
    // Nennt die Antwort beide Preise samt „Mitglieder“, stimmt sie
    const unlabelled = new Set(clausesOf([price]).flatMap((c) => (c.label === undefined ? [...c.money] : [])));
    const isOnlyMembers = [...unlabelled].some((n) => {
      const said = own.filter((c) => c.money.has(n));
      return said.length > 0 && said.every((c) => c.label === "mitglieder");
    });
    if (isOnlyMembers && (FOR_OTHERS.test(text) || forAll.length > 0)) return "der Betrag gilt nur für Mitglieder";
    // „Mitglieder/Nichtmitglieder: 48 €/64 €“: Eine Zeile nennt beide, sagt aber nicht für jeden Betrag, wem er gilt
    const isMixed = lines.some((l, i) => {
      if (labelOf(l) !== undefined || !FOR_OTHERS.test(l)) return false;
      const parts = clauses.filter((c) => c.line === i);
      return (
        parts.some((c) => c.money.size > 0 && c.label === undefined) || parts.some((c) => c.label && c.money.size === 0)
      );
    });
    const isOpen = own.some((c) => c.label === undefined) && clauses.some((c) => c.label && c.money.size === 0);
    if (unlabelled.size > 0 && FOR_OTHERS.test(text) && (isMixed || isOpen) && moneyIn(lines).size > 1)
      return "unklar, welcher Betrag für Mitglieder gilt";
  }
  if (hasOwnFee(text) || FOR_OTHERS.test(text)) return false;
  if (MEMBER.test(text)) {
    // „Kurs 90 €, für Mitglieder 80 €“: beides Kurspreise
    if (clauses.some((c) => c.label === "mitglieder" && forAll.some((a) => a.line === c.line) && c.money.size > 0))
      return false;
    return forMembers.length > 0 || !clauses.some((c) => c.label === "mitglieder" && c.money.size > 0);
  }
  return MEMBER.test(p.head) || FEE_PAGE.test(p.head) ? undefined : false;
}

/** „45,-“ und „12,50“ stehen auf Seiten ohne Eurozeichen; dass es ein Preis ist, müssen die Zeilen sagen */
const inEuro = (price: string): string => {
  const plain = price.replace(/(\d),(?:-+|–|—)(?:\s*(?:€|euro?(?!\p{L})))?/giu, "$1 €");
  return /^\d+(?:[.,]\d{2})?$/u.test(plain) ? `${plain} €` : plain;
};

/** „Unsere Beiträge ab 01.01.2027“, „gültig ab …“: Das Datum gilt der Liste, nicht einem Termin */
const VALIDITY =
  /gültig|(?<!\p{L})stand(?!\p{L})|(?<!\p{L})(?:beitr(?:ag|äge)|beitragsordnung|preis|gebühren|tarif)\p{L}*\s+(?:ab|seit)(?!\p{L})/iu;
/** Eine Liste, die zu den Terminen noch nicht oder heute nicht mehr gilt, bleibt ein Widerspruch */
function isInForce(line: string, offer: Offer, today: string): boolean {
  const last =
    offer.sessions
      .map((s) => berlinIsoDate(s.start))
      .sort()
      .at(-1) ?? today;
  const days = [...statedDays(line)].flatMap((d) => nearestDate(d, today) ?? []).sort();
  const until = /(?<!\p{L})bis(?!\p{L})/iu.test(line) ? days.pop() : undefined;
  return (until === undefined || until >= today) && days.every((day) => day <= last);
}
function withoutValidity(lines: readonly string[], offer: Offer, today: string): readonly string[] {
  const isValidity = (l: string) =>
    VALIDITY.test(l) &&
    isInForce(l, offer, today) &&
    !/€|euro?(?!\p{L})|\d,[-–—]/iu.test(l) &&
    !/\d{1,2}[:.]\d{2}\s*uhr/iu.test(l);
  const rest = lines.filter((l) => !isValidity(l));
  return rest.length > 0 ? rest : lines;
}

export function provePrice(
  offer: Offer,
  answer: { price: string; membershipFee: boolean },
  p: Proof,
): Proven<NonNullable<Added["price"]>["value"]> {
  const other = foreignReason(offer, { ...p, lines: withoutValidity(p.lines, offer, p.today) });
  if (other) return no(other);
  const price = withoutContacts(inEuro(answer.price.replace(/\s+/gu, " ").trim()));
  if (price.length > MAX_PRICE) return no("Preis zu lang");
  const asked = new Set([...moneyIn([price]), ...amounts(price)]);
  if (asked.size === 0) {
    if (!/kasse|krankenversicherung/iu.test(price)) return no("kein Betrag");
    const says = p.lines.some((l) => INSURANCE.test(l) && COVERS.test(l) && !DENIES.test(l));
    return says ? yes({ price: PAID_BY_INSURANCE }) : no("die Zeilen nennen keine Krankenkasse, die zahlt");
  }
  const stated = moneyIn(p.lines);
  // Ein Preis, den der Code nicht als Geld erkennt: Die Bestätigung sieht, was die Zahl bedeutet
  if (stated.size === 0 && !(PRICE_HINT.test(p.lines.join("\n")) && statesNumbers(p.lines, [...asked])))
    return no("die Zeilen nennen keinen Preis");
  const missing =
    stated.size === 0 ? [] : [...asked].filter((n) => !stated.has(n)).map((n) => n.toLocaleString("de-DE"));
  if (missing.length > 0) return no(`die Zeilen nennen keine ${missing.join(", ")} €`);
  const isFee = membershipOf(asked, price, answer.membershipFee, p);
  if (typeof isFee === "string") return no(isFee);
  // Steht es nur im Kopf der Seite, gilt, was das Modell sagt: Es hat sie ganz gelesen
  if (isFee !== undefined && isFee !== answer.membershipFee)
    return no(isFee ? "Mitgliedsbeitrag nicht gekennzeichnet" : "kein Mitgliedsbeitrag");
  return yes(answer.membershipFee ? { price, membershipFee: true } : { price });
}
