/**
 * Zeichnet „Zwergenplan in Zahlen“ (Plan 0090, E2, E5): rein, (Daten, Auswahl) → HTML. Der Build füllt damit die Seite,
 * `main.ts` zeichnet nach jeder Auswahl die betroffenen Teile mit denselben Funktionen neu. Alles Fremde geht durch `esc`.
 */
import type { RegionId } from "../domain/regions.ts";
import { IMPRINT_PATH } from "../domain/share.ts";
import {
  type CityStats,
  type DistrictStats,
  type EmptyReason,
  type Gap,
  type Known,
  type Places,
  REACH_MINUTES,
  type ZahlenFile,
} from "./types.ts";

export interface Choice {
  measure: "angebote" | "termine";
  city: RegionId;
  scope: "erreichbar" | "stadtteil";
  /** Stelle in `REACH_MINUTES` */
  minutes: "0" | "1" | "2";
  /** Name des Stadtteils; `undefined`: der mit dem meisten Angebot */
  district: string | undefined;
  /** Monate */
  age: number;
}

export const firstChoice = (z: ZahlenFile): Choice => ({
  measure: "angebote",
  city: z.cities[0]?.id ?? "nuernberg",
  scope: "erreichbar",
  minutes: "1",
  district: undefined,
  age: 10,
});

/** Darunter steht nur die Zahl: Aus einer Handvoll Angebote wird kein Anteil (E4) */
const MIN_SHARE = 10;
const MAX_AGE = 36;

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (text: string) => text.replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);
const oneDigit = (x: number) => x.toLocaleString("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const whole = (x: number) => Math.round(x).toLocaleString("de-DE");
const percent = (part: number, of: number) => (of > 0 ? Math.round((100 * part) / of) : 0);
/** „100 %“ nur, wenn nichts fehlt, „0 %“ nur, wenn alles fehlt */
export function knownPercent({ known, of }: Known): number {
  const p = percent(known, of);
  if (known < of && p === 100) return 99;
  return known > 0 && p === 0 ? 1 : p;
}
/** „A, B und C“ */
const listed = (names: readonly string[]) =>
  names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} und ${names.at(-1)}`;
/** „Studio X (ehem. Y)“ → „Studio X“ */
const shortName = (name: string) => name.split(/ [–(]/)[0] ?? name;
const offersText = (n: number) => `${whole(n)} ${n === 1 ? "Angebot" : "Angebote"}`;
const dayText = (iso: string) => `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}.`;

const cityOf = (z: ZahlenFile, id: RegionId): CityStats => {
  const city = z.cities.find((c) => c.id === id) ?? z.cities[0];
  if (!city) throw new Error("Zahlen ohne Stadt");
  return city;
};

/** Ungewichtetes Mittel über die Städte, für die `of` etwas ergibt; erst ab zwei Städten (E3) */
export function average(z: ZahlenFile, of: (c: CityStats) => number | undefined): number | undefined {
  const values = z.cities.map(of).filter((v): v is number => v !== undefined && Number.isFinite(v));
  return values.length > 1 ? values.reduce((a, b) => a + b, 0) / values.length : undefined;
}
const share = (part: number, of: number) => (of > 0 ? part / of : undefined);
const averageText = (v: number | undefined) => (v === undefined ? "" : `, Schnitt&nbsp;${Math.round(100 * v)}&nbsp;%`);

/** „22 bis 53 % voll“; unter zehn Angeboten die Zahlen */
export function placesText(p: Places): string {
  if (p.n === 0) return "keine Anmeldung nötig";
  if (p.n < MIN_SHARE) return `${p.full} von ${p.n} voll${p.unknown > 0 ? `, ${p.unknown} unbekannt` : ""}`;
  const low = percent(p.full, p.n);
  const high = percent(p.full + p.unknown, p.n);
  return low === high ? `${low}&nbsp;% voll` : `${low} bis ${high}&nbsp;% voll`;
}

type Tone = "full" | "unknown" | "free" | "none";
const TONES: Record<Tone, string> = {
  full: "ausgebucht oder Warteliste",
  unknown: "unbekannt",
  free: "Plätze frei",
  none: "ohne Anmeldung",
};
const legend = (tones: readonly Tone[]) =>
  `<p class="key">${tones.map((t) => `<span><i class="${t}"></i>${TONES[t]}</span>`).join("")}</p>`;

/** Gestapelter Balken; `width` in Prozent */
function stack(p: Places, rest = 0, width = 100): string {
  const parts: [Tone, number][] = [
    ["full", p.full],
    ["unknown", p.unknown],
    ["free", p.free],
    ["none", rest],
  ];
  const shown = parts.filter(([, n]) => n > 0);
  if (shown.length === 0) return "";
  const label = shown.map(([t, n]) => `${n} ${TONES[t]}`).join(", ");
  return `<div class="stack" role="img" aria-label="${label}" title="${label}" style="width:${width}%">${shown
    .map(([t, n]) => `<i class="${t}" style="flex:${n} 0 0"></i>`)
    .join("")}</div>`;
}

const averageMark = (at: number) => `<i class="avg" style="left:${at}%"></i>`;
const averageKey = (text: string) =>
  `<p class="key m"><span><i class="tick"></i>Schnitt aller Städte: ${text}</span></p>`;

function bar(label: string, value: number, max: number, text: string, mean?: number): string {
  const width = max > 0 ? (100 * value) / max : 0;
  return `<li class="bar"><b>${label}</b><span class="track">${value > 0 ? `<i class="fill" style="width:${width}%"></i>` : ""}${
    mean === undefined ? "" : averageMark((100 * mean) / max)
  }</span><span class="v">${text}</span></li>`;
}
const bars = (items: readonly string[]) => `<ul class="bars">${items.join("")}</ul>`;

// ── Für Eltern ──────────────────────────────────────────────────────────────────────────────────────────────────────

const amount = (c: CityStats, o: Choice) => (o.measure === "angebote" ? c.offers : c.sessionsPerWeek);

function supply(z: ZahlenFile, o: Choice): string {
  const rate = (c: CityStats) => (10_000 * amount(c, o)) / c.population;
  const list = [...z.cities].sort((a, b) => rate(b) - rate(a));
  const max = rate(cityOf(z, list[0]?.id ?? o.city));
  const mean = average(z, rate);
  const open = z.cities.filter((c) => c.openEnded > 0);
  const least = o.measure === "termine" && open.length > 0;
  return `<h3>${o.measure === "angebote" ? "Angebote" : "Termine pro Woche"} je 10.000 Einwohner</h3>
${bars(list.map((c) => bar(c.name, rate(c), max, oneDigit(rate(c)), mean)))}
${mean === undefined ? "" : averageKey(oneDigit(mean))}
<p class="m">In absoluten Zahlen: ${list.map((c) => `${c.name}&nbsp;${whole(amount(c, o))}`).join(", ")}.${
    least
      ? ` Das sind Mindestwerte: Zu einigen Kursen nennt niemand das Ende (${open.map((c) => `${c.name}&nbsp;${c.openEnded}`).join(", ")}).`
      : ""
  }</p>`;
}

function demand(z: ZahlenFile): string {
  const low = average(z, (c) => share(c.places.full, c.places.n));
  const high = average(z, (c) => share(c.places.full + c.places.unknown, c.places.n));
  return `<h3>Wie viele Angebote sind voll?</h3>
${legend(["full", "unknown", "free"])}
${z.cities
  .map(
    (c) =>
      `<div class="item"><p class="line"><b>${c.name}</b><b>${placesText(c.places)}</b></p>${stack(c.places)}${c.places.n > 0 ? `<p class="m">${c.places.full} voll, ${c.places.unknown} unbekannt, ${c.places.free} mit freien Plätzen</p>` : ""}</div>`,
  )
  .join("")}
${low === undefined || high === undefined ? "" : `<p class="m">Im Schnitt aller Städte: ${Math.round(100 * low)} bis ${Math.round(100 * high)}&nbsp;% voll.</p>`}
<p class="m">Nur Angebote mit Anmeldung. Die Spanne reicht von „alle unbekannten sind frei“ bis „alle unbekannten sind voll“. Wo sich zwei Spannen überlappen, lässt sich nicht sagen, in welcher Stadt mehr ausgebucht ist.</p>`;
}

const hasReach = (c: CityStats) => c.districts.some((d) => d.reach);
/** Ohne eine einzige Wegzeit (Netz ohne Fahrplan) bleibt nur „Im Stadtteil“ */
const scopeOf = (c: CityStats, o: Choice) => (hasReach(c) ? o.scope : "stadtteil");
const amountIn = (c: CityStats, o: Choice) => (d: DistrictStats) =>
  scopeOf(c, o) === "stadtteil" ? d.here : d.reach?.[Number(o.minutes) as 0 | 1 | 2];
const valueText = (v: number | undefined) => (v === undefined ? "k. A." : whole(v));

function ranked(c: CityStats, o: Choice): DistrictStats[] {
  const value = amountIn(c, o);
  return [...c.districts].sort((a, b) => (value(b) ?? -1) - (value(a) ?? -1) || a.name.localeCompare(b.name, "de"));
}
const chosenDistrict = (c: CityStats, o: Choice): DistrictStats | undefined =>
  c.districts.find((d) => d.name === o.district) ?? ranked(c, o)[0];

function districtLead(z: ZahlenFile, o: Choice): string {
  const c = cityOf(z, o.city);
  const none = c.districts.filter((d) => d.here === 0);
  const mean = average(z, (x) => share(x.districts.filter((d) => d.here === 0).length, x.districts.length));
  const near = none.flatMap((d) => (d.reach ? [d.reach[1]] : [])).sort((a, b) => a - b);
  const middle = near[Math.floor(near.length / 2)];
  return `<h2>Stadtteile in ${c.name}</h2>
<p>${none.length} von ${c.districts.length} Stadtteilen (${percent(none.length, c.districts.length)}&nbsp;%${averageText(mean)}) haben kein eigenes Angebot.${
    middle === undefined
      ? ""
      : ` Von der Hälfte dieser Stadtteile sind mit Bus und Bahn in 30 Minuten trotzdem mindestens ${whole(middle)} erreichbar.`
  }</p>`;
}

function districtSelect(z: ZahlenFile, o: Choice): string {
  const c = cityOf(z, o.city);
  const chosen = chosenDistrict(c, o);
  return [...c.districts]
    .sort((a, b) => a.name.localeCompare(b.name, "de"))
    .map((d) => `<option${d === chosen ? " selected" : ""}>${esc(d.name)}</option>`)
    .join("");
}

function districtPick(z: ZahlenFile, o: Choice): string {
  const d = chosenDistrict(cityOf(z, o.city), o);
  if (!d) return "";
  const reach = REACH_MINUTES.map((m, i) => `<li><b>${valueText(d.reach?.[i])}</b> in ${m} Min.</li>`).join("");
  return `<h3>${esc(d.name)}</h3><ul class="nums"><li><b>${d.here}</b> im Stadtteil</li>${reach}</ul>`;
}

/** 0 = nichts, 1 bis 5 = Fünftel des größten Werts */
const step = (v: number, max: number) => (v > 0 && max > 0 ? Math.min(5, Math.ceil((5 * v) / max)) : 0);

/** Einheiten der viewBox; auf dem Telefon etwa ein Pixel */
const MAP = { width: 300, maxHeight: 340, pad: 20, dot: 7, letter: 7.4, labels: 5 } as const;

/** Punkte in der viewBox, Norden oben */
export function mapPoints(c: CityStats): {
  height: number;
  points: { district: DistrictStats; x: number; y: number }[];
} {
  const scale = Math.cos(((c.districts[0]?.lat ?? 0) * Math.PI) / 180);
  const xs = c.districts.map((d) => d.lon * scale);
  const ys = c.districts.map((d) => -d.lat);
  const [x0, y0] = [Math.min(...xs), Math.min(...ys)];
  const [w, h] = [Math.max(...xs) - x0, Math.max(...ys) - y0];
  const size = Math.min((MAP.width - 2 * MAP.pad) / (w || 1), (MAP.maxHeight - 2 * MAP.pad) / (h || 1));
  const left = (MAP.width - w * size) / 2;
  return {
    height: Math.round(h * size + 2 * MAP.pad),
    points: c.districts.map((district, i) => ({
      district,
      x: left + ((xs[i] ?? x0) - x0) * size,
      y: MAP.pad + ((ys[i] ?? y0) - y0) * size,
    })),
  };
}

type Box = { x: number; y: number; w: number; h: number };
const overlap = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

function districtMap(z: ZahlenFile, o: Choice): string {
  const c = cityOf(z, o.city);
  if (c.districts.length === 0) return "";
  const value = amountIn(c, o);
  const chosen = chosenDistrict(c, o);
  const { points, height } = mapPoints(c);
  const max = Math.max(...c.districts.map((d) => value(d) ?? 0));
  const order = ranked(c, o).flatMap((d) => points.filter((p) => p.district === d));
  type Point = (typeof points)[number];
  /** mit Kontur (zahlen.css, `circle`) */
  const radius = (p: Point) => (p.district === chosen ? MAP.dot + 5 : MAP.dot + 1);
  const dotBox = (p: Point): Box => ({ x: p.x - radius(p), y: p.y - radius(p), w: 2 * radius(p), h: 2 * radius(p) });
  // Namen: zuerst der gewählte, dann die größten, jeder nur, wo er nichts verdeckt
  const boxes: Box[] = [];
  const labels: string[] = [];
  for (const p of [...order.filter((q) => q.district === chosen), ...order.filter((q) => q.district !== chosen)]) {
    if (labels.length >= MAP.labels) break;
    if (p.district !== chosen && !value(p.district)) continue;
    const w = p.district.name.length * MAP.letter;
    const gap = radius(p) + 4;
    const spots: [Box, string][] = [
      [{ x: p.x + gap, y: p.y - 9, w, h: 18 }, "start"],
      [{ x: p.x - gap - w, y: p.y - 9, w, h: 18 }, "end"],
      [{ x: p.x - w / 2, y: p.y - gap - 15, w, h: 18 }, "middle"],
      [{ x: p.x - w / 2, y: p.y + gap - 3, w, h: 18 }, "middle"],
    ];
    const free = ([b]: [Box, string]) =>
      b.x >= 0 &&
      b.x + w <= MAP.width &&
      b.y >= 0 &&
      b.y + b.h <= height &&
      !boxes.some((q) => overlap(b, q)) &&
      !points.some((q) => q !== p && overlap(b, dotBox(q)));
    const spot = spots.find(free);
    if (!spot) continue;
    const [box, anchor] = spot;
    boxes.push(box);
    const x = { start: box.x, middle: p.x, end: box.x + w }[anchor] ?? box.x;
    labels.push(
      `<text x="${x.toFixed(1)}" y="${(box.y + 13.5).toFixed(1)}" text-anchor="${anchor}">${esc(p.district.name)}</text>`,
    );
  }
  // die größten zuletzt, ganz oben der gewählte: Sein Ring ist oft die einzige Markierung
  const dots = [...order]
    .reverse()
    .sort((a, b) => Number(a.district === chosen) - Number(b.district === chosen))
    .map(({ district, x, y }) => {
      const v = value(district);
      const on = district === chosen;
      return `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${on ? MAP.dot + 3 : MAP.dot}" class="s${v === undefined ? "x" : step(v, max)}${on ? " on" : ""}"><title>${esc(district.name)}: ${valueText(v)}</title></circle>`;
    })
    .join("");
  const steps = max > 0 ? [1, 2, 3, 4, 5].map((s) => ({ s, to: Math.floor((max * s) / 5) })) : [];
  const key = steps
    .filter(({ to }, i) => to > (steps[i - 1]?.to ?? 0))
    .map(({ s, to }) => `<span><i class="s${s}"></i>bis ${to}</span>`);
  return `<svg viewBox="0 0 ${MAP.width} ${height}" role="img" aria-label="Karte der Stadtteile von ${c.name}, die Zahlen stehen in der Liste darunter">${dots}${labels.join("")}</svg>
<p class="key"><span><i class="s0"></i>keins</span>${key.join("")}${c.districts.some((d) => value(d) === undefined) ? '<span><i class="sx"></i>keine Angabe</span>' : ""}</p>`;
}

function districtRank(z: ZahlenFile, o: Choice): string {
  const c = cityOf(z, o.city);
  const value = amountIn(c, o);
  const list = ranked(c, o);
  const max = Math.max(0, ...list.map((d) => value(d) ?? 0));
  const items = (of: readonly DistrictStats[]) =>
    bars(of.map((d) => bar(esc(d.name), value(d) ?? 0, max, valueText(value(d)))));
  const top = list.slice(0, 6).filter((d) => value(d));
  return `<h3>${scopeOf(c, o) === "stadtteil" ? "Die meisten Angebote vor Ort" : `Die meisten Angebote in ${REACH_MINUTES[Number(o.minutes) as 0 | 1 | 2]}&nbsp;Minuten`}</h3>
${items(top)}<details><summary>Alle Stadtteile</summary>${items(list)}</details>`;
}

function districtNote(z: ZahlenFile, o: Choice): string {
  const c = cityOf(z, o.city);
  const together = c.reachCities.length > 1 ? `, ${listed(c.reachCities)} zusammen` : "";
  return `${hasReach(c) ? `„Erreichbar“ heißt: Tür zu Tür an einem Dienstagvormittag, mit Warten und höchstens einem Umstieg${together}. ` : ""}Jeder Stadtteil steht für seinen Mittelpunkt, jedes Angebot zählt zum nächsten.${
    c.farOff > 0
      ? ` ${offersText(c.farOff)} ${c.farOff === 1 ? "liegt" : "liegen"} weiter als 2,5 km von jedem Stadtteilpunkt und ${c.farOff === 1 ? "fehlt" : "fehlen"} bei „Im Stadtteil“.`
      : ""
  }`;
}

const DAYS = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"] as const;
function heat(z: ZahlenFile, o: Choice): string {
  const c = cityOf(z, o.city);
  const max = Math.max(...c.heat.flat());
  const sum = (x: CityStats, of: (row: readonly number[], day: number) => number) =>
    x.heat.reduce((a, row, day) => a + of(row, day), 0);
  const all = (row: readonly number[]) => row.reduce((a, b) => a + b, 0);
  const line = (label: string, of: (row: readonly number[], day: number) => number) => {
    const part = (x: CityStats) => share(sum(x, of), sum(x, all));
    const own = part(c);
    return own === undefined
      ? ""
      : `${label}: <b>${Math.round(100 * own)}&nbsp;%</b> der Termine${averageText(average(z, part))}`;
  };
  const lines = [line("Bis 12 Uhr", (row) => row[0] ?? 0), line("Am Wochenende", (row, d) => (d > 4 ? all(row) : 0))];
  return `<h2>Wann ist etwas los?</h2><p class="m">Termine je Woche in ${c.name}, Mittel aus vier typischen Wochen zwischen ${dayText(c.heatSpan[0])} und ${dayText(c.heatSpan[1])}</p>
<table class="cells"><thead><tr><td></td><th scope="col">bis 12 Uhr</th><th scope="col">12 bis 15</th><th scope="col">ab 15 Uhr</th></tr></thead><tbody>${c.heat
    .map(
      (row, i) =>
        `<tr><th scope="row">${DAYS[i] ?? ""}</th>${row
          .map((v) => `<td class="s${step(v, max)}">${v > 0 && v < 1 ? "&lt; 1" : whole(v)}</td>`)
          .join("")}</tr>`,
    )
    .join("")}</tbody></table><p class="m">${lines.filter(Boolean).join("<br>")}</p>`;
}

function age(z: ZahlenFile, o: Choice): string {
  const c = cityOf(z, o.city);
  const of = c.known.age.of;
  const known = c.known.age.known;
  const mean = (m: number) => average(z, (x) => share(x.ages[m] ?? 0, x.known.age.known));
  const max = Math.max(1, ...c.ages, ...c.ages.map((_, m) => (mean(m) ?? 0) * known));
  const now = c.ages[o.age] ?? 0;
  const columns = c.ages
    .map(
      (v, m) =>
        `<span title="${m} Monate: ${offersText(v)}">${v > 0 ? `<i class="${m === o.age ? "on" : ""}" style="height:${(100 * v) / max}%"></i>` : ""}</span>`,
    )
    .join("");
  // Stufenlinie über den Säulen, zweimal gezeichnet: Der Saum trennt sie auch von der gewählten Säule
  const steps = c.ages.flatMap((_, m) => {
    const at = mean(m);
    return at === undefined ? [] : [`${(100 - (100 * at * known) / max).toFixed(1)}H${m + 1}`];
  });
  const path = `<path d="M0 ${steps.join("V")}"/>`;
  const line =
    steps.length > 0 ? `<svg viewBox="0 0 ${MAX_AGE + 1} 100" preserveAspectRatio="none">${path}${path}</svg>` : "";
  const missing = of - known;
  return `<p><b class="big">${whole(now)}</b> ${now === 1 ? "Angebot" : "Angebote"} in ${c.name} ${now === 1 ? "passt" : "passen"} mit ${o.age}&nbsp;${o.age === 1 ? "Monat" : "Monaten"}${
    known >= MIN_SHARE
      ? `<br><span class="m">${percent(now, known)}&nbsp;% der Angebote mit Altersangabe${averageText(mean(o.age))}</span>`
      : ""
  }</p>
<div class="ages" aria-hidden="true">${columns}${line}</div>
<div class="axis" aria-hidden="true">${[0, 6, 12, 18, 24, 30, 36].map((m) => `<span style="left:${(100 * (m + 0.5)) / (MAX_AGE + 1)}%">${m}</span>`).join("")}</div>
${line ? '<p class="key m" aria-hidden="true"><span><i class="dash"></i>Schnitt aller Städte</span></p>' : ""}${missing > 0 ? `<p class="m">${missing === 1 ? "Ein weiteres Angebot nennt" : `${whole(missing)} weitere Angebote nennen`} kein Alter.</p>` : ""}`;
}

function topics(z: ZahlenFile, o: Choice): string {
  const c = cityOf(z, o.city);
  const of = (x: CityStats, label: string) => x.topics.find((t) => t.label === label)?.offers ?? 0;
  const max = Math.max(...c.topics.map((t) => t.offers));
  return `<h2>Welche Themen gibt es in ${c.name}, und wo wird es eng?</h2>${legend(["full", "unknown", "free", "none"])}
${[...c.topics]
  .sort((a, b) => b.offers - a.offers)
  .map(
    (t) =>
      `<div class="item"><p class="line"><b>${esc(t.label)}</b>${t.places.n >= MIN_SHARE ? `<b>${placesText(t.places)}</b>` : ""}</p>${stack(t.places, t.offers - t.places.n, (100 * t.offers) / max)}<p class="m">${offersText(t.offers)}, ${percent(t.offers, c.offers)}&nbsp;% aller${averageText(average(z, (x) => share(of(x, t.label), x.offers)))}</p></div>`,
  )
  .join("")}`;
}

function free(z: ZahlenFile, o: Choice): string {
  const c = cityOf(z, o.city);
  const item = (label: string, of: (x: CityStats) => number) =>
    `<li><b>${whole(of(c))}</b> <span>${label}<br>${percent(of(c), c.offers)}&nbsp;%${averageText(average(z, (x) => share(of(x), x.offers)))}</span></li>`;
  return `<h2>Spontan und kostenlos in ${c.name}</h2><ul class="nums three">${item("kostenlos", (x) => x.free)}${item(
    "ohne Anmeldung",
    (x) => x.withoutRegistration,
  )}${item("beides", (x) => x.freeAndWithout)}</ul>`;
}

// ── Wie gut sind die Daten? ─────────────────────────────────────────────────────────────────────────────────────────

function lever({ lever: l }: ZahlenFile): string {
  if (!l) return "";
  const before = percent(l.cityUnknown, l.places.n);
  const after = percent(l.cityUnknown - l.unknown, l.places.n);
  const rest = l.cityUnknown - l.unknown;
  const name = esc(shortName(l.provider));
  const parts: [string, number][] = [
    ["full", l.places.full],
    ["known", l.unknown],
    ["unknown", rest],
    ["free", l.places.free],
  ];
  return `<section><h2>Eine Quelle macht den größten Unterschied</h2><div class="two"><div>
<p>In ${l.city} ist bei ${l.cityUnknown} Angeboten unbekannt, ob Plätze frei sind. ${l.unknown} davon gehören zu: ${name}.</p>
<p>Wäre der Status dort bekannt, würde die Spanne für ganz ${l.city} von ${before} auf ${after} Prozentpunkte schrumpfen.</p></div><div>
<div class="item"><p class="line"><b>Heute</b><b>${placesText(l.places)}</b></p>${stack(l.places)}</div>
<div class="item"><p class="line"><b>Dann</b><b>${after}&nbsp;% unbekannt</b></p><div class="stack" aria-hidden="true">${parts
    .filter(([, n]) => n > 0)
    .map(([t, n]) => `<i class="${t}" style="flex:${n} 0 0"></i>`)
    .join("")}</div></div>
<p class="key"><span><i class="full"></i>voll</span><span><i class="known"></i>dann bekannt</span><span><i class="unknown"></i>unbekannt</span><span><i class="free"></i>Plätze frei</span></p></div></div></section>`;
}

const KNOWN: [string, keyof CityStats["known"]][] = [
  ["Plätze", "places"],
  ["Alter", "age"],
  ["Preis", "price"],
  ["Ende", "end"],
  ["Lage", "location"],
];
/** Eine Zeile je Stadt: Neue Städte verlängern die Tabelle, breiter wird sie nicht (Plan 0091). Der Rahmen scrollt nur bei großer Schrift */
const cityTable = (
  z: ZahlenFile,
  label: string,
  heads: readonly string[],
  cells: (c: CityStats) => string,
  last = "",
) =>
  `<div class="scroll" role="region" aria-label="${label}" tabindex="0"><table class="cells"><thead><tr><td></td>${heads
    .map((h) => `<th scope="col" style="width:${Math.round(78 / heads.length)}%">${h}</th>`)
    .join(
      "",
    )}</tr></thead><tbody>${z.cities.map((c) => `<tr><th scope="row">${c.name}</th>${cells(c)}</tr>`).join("")}${last}</tbody></table></div>`;

function known(z: ZahlenFile): string {
  const cell = (k: Known) => {
    if (k.of === 0) return "<td>–</td>";
    const p = knownPercent(k);
    return `<td class="s${Math.max(1, Math.ceil(p / 20))}" title="${k.known} von ${k.of}">${p}</td>`;
  };
  const means = KNOWN.map(([, key]) => {
    const mean = average(z, (c) => share(c.known[key].known, c.known[key].of));
    return `<td>${mean === undefined ? "–" : `${Math.min(Math.round(100 * mean), mean < 1 ? 99 : 100)}`}</td>`;
  }).join("");
  return `<section><h2>Welche Angaben sind bekannt?</h2><p class="m">Bei wie viel Prozent der Angebote die Angabe vorliegt. Je stärker sich die Farbe vom Hintergrund abhebt, desto vollständiger.</p>
${cityTable(
  z,
  "Bekannte Angaben je Stadt",
  KNOWN.map(([head]) => head),
  (c) => KNOWN.map(([, key]) => cell(c.known[key])).join(""),
  z.cities.length > 1 ? `<tr><th scope="row">Schnitt</th>${means}</tr>` : "",
)}
<p class="m">Plätze: ob welche frei sind, nur Angebote mit Anmeldung. Preis: nur kostenpflichtige. Ende: Kursende, nur Kurse.</p></section>`;
}

const SHOWN: Record<Gap["shown"], string> = {
  ja: "zeigt&nbsp;Plätze",
  teilweise: "zeigt&nbsp;teilweise",
  nein: "zeigt&nbsp;keine",
  unbekannt: "ungeprüft",
};
function gaps(z: ZahlenFile): string {
  if (z.gaps.length === 0) return "";
  const max = z.gaps[0]?.unknown ?? 1;
  return `<section><h2>Wo die Platzangaben fehlen</h2><p>Die Anbieter mit den meisten Angeboten, bei denen wir nicht wissen, ob Plätze frei sind. Rot heißt: Laut unserem Katalog zeigt die Website Plätze, wir lesen sie aber nicht. Dort lohnt sich Nacharbeit.</p>
<ul class="bars gaps">${z.gaps
    .map(
      (g) =>
        `<li class="bar"><span><b>${esc(shortName(g.provider))}</b><br><span class="m">${g.city}, ${SHOWN[g.shown]}</span></span><span class="track"><i class="fill${g.shown === "ja" ? " full" : ""}" style="width:${(100 * g.unknown) / max}%"></i></span><span class="v">${g.unknown}</span></li>`,
    )
    .join("")}</ul></section>`;
}

function dependence(z: ZahlenFile): string {
  const part = (c: CityStats) => c.largest.offers / c.offers;
  const mean = average(z, part);
  return `<section><h2>Abhängigkeit vom größten Anbieter</h2><p class="m">Anteil an allen Angeboten der Stadt</p>
${bars(
  [...z.cities]
    .sort((a, b) => part(b) - part(a))
    .map((c) =>
      bar(
        `${c.name}<br><span class="m">${esc(shortName(c.largest.name))}</span>`,
        part(c),
        1,
        `${percent(c.largest.offers, c.offers)}&nbsp;%`,
        mean,
      ),
    ),
)}${mean === undefined ? "" : averageKey(`${Math.round(100 * mean)}&nbsp;%`)}</section>`;
}

const REASONS: Record<EmptyReason, string> = {
  "nicht-gelesen": "lesen wir nicht ein, etwa weil Termine online fehlen oder nur in einer App stehen",
  "laeuft-schon": "alle Kurse haben schon begonnen",
  sammelkalender: "kommt über einen Sammelkalender",
  "nichts-gefunden": "derzeit nichts gefunden",
};
function catalog(z: ZahlenFile): string {
  const empty = z.cities.filter((c) => c.empty.length > 0);
  return `<section><h2>Anbieter im Katalog</h2>
${cityTable(z, "Anbieter je Stadt", ["im Katalog", "mit Angeboten", "Eintrag älter als 60&nbsp;Tage"], (c) =>
  [c.providers, c.activeProviders, c.oldEntries].map((n) => `<td>${whole(n)}</td>`).join(""),
)}
${
  empty.length === 0
    ? ""
    : `<details><summary>Anbieter ohne aktuelle Angebote</summary>${empty
        .map(
          (c) =>
            `<h3>${c.name}</h3><ul>${c.empty.map((e) => `<li>${esc(e.name)}: <span class="m">${REASONS[e.reason]}</span></li>`).join("")}</ul>`,
        )
        .join("")}</details>`
}</section>`;
}

function method({ method: m }: ZahlenFile): string {
  const row = (label: string, [a, b]: [number, number], note: string, own = false) =>
    `<div class="item"><p class="line"><b>${label}</b><b>${Math.round(100 * a)} bis ${Math.round(100 * b)}&nbsp;%</b></p><div class="range" aria-hidden="true"><i class="${own ? "own" : ""}" style="left:${100 * a}%;width:${100 * (b - a)}%"></i></div><p class="m">${note}</p></div>`;
  const text = `<p>Ein Konfidenzintervall setzt voraus, dass die bekannten Angebote eine zufällige Auswahl sind. Das sind sie nicht: Meist nennt ein Anbieter die Plätze für alle seine Angebote oder für keins.${
    m ? ` In ${m.city} gilt das für ${m.allOrNone} von ${m.providers} Anbietern mit Anmeldung.` : ""
  }</p><p>Zählt man einzelne Angebote, wirkt das Ergebnis deshalb viel zu genau. Die Spanne kommt ohne Annahme aus: Der wahre Anteil unter den erfassten Angeboten liegt darin, solange die gelesenen Angaben stimmen.</p>`;
  return `<section><h2>Warum Spannen statt Konfidenzintervalle?</h2>${
    m
      ? `<div class="two"><div>${text}</div><div><h3>Anteil voller Angebote in ${m.city}</h3>${row("Angebote einzeln gezählt", m.single, "95-%-Intervall, zu genau")}${row("Anbieter als Ganzes gezählt", m.clustered, "95-%-Intervall, nur wenn die übrigen Anbieter ähnlich sind")}${row("Spanne ohne Annahme", m.span, "zeigen wir", true)}</div></div>`
      : text
  }</section>`;
}

// ── Ganze Seite ─────────────────────────────────────────────────────────────────────────────────────────────────────

/** Teile, die von der Auswahl abhängen; `main.ts` ersetzt den Inhalt von `[data-part=…]` */
export const PARTS = {
  supply,
  districtLead,
  districtSelect,
  districtPick,
  districtMap,
  districtRank,
  districtNote,
  heat,
  age,
  topics,
  free,
} as const satisfies Record<string, (z: ZahlenFile, o: Choice) => string>;
export type Part = keyof typeof PARTS;

/** Ist die Zeitwahl zu sehen? Bei „Im Stadtteil“ und ohne Wegzeiten nicht */
export const minutesShown = (z: ZahlenFile, o: Choice) => scopeOf(cityOf(z, o.city), o) === "erreichbar";
export const scopeShown = (z: ZahlenFile, o: Choice) => hasReach(cityOf(z, o.city));

/** Umschalter: `main.ts` liest `data-key` und `data-value` und setzt `aria-pressed` */
const buttons = (label: string, key: keyof Choice, o: Choice, options: readonly [string, string][], more = "") =>
  `<div class="row choice" role="group" aria-label="${label}"${more}>${options
    .map(
      ([value, text]) =>
        `<button type="button" data-key="${key}" data-value="${value}" aria-pressed="${o[key] === value}">${text}</button>`,
    )
    .join("")}</div>`;

const stamp = (iso: string) => `${dayText(iso)}${iso.slice(0, 4)}`;

export function page(z: ZahlenFile, o: Choice, base: string): string {
  const part = (name: Part, tag = "div") => `<${tag} data-part="${name}">${PARTS[name](z, o)}</${tag}>`;
  const cities = z.cities.map((c): [string, string] => [c.id, c.name]);
  const beyond = z.cities.filter((c) => c.beyondCity).map((c) => c.name);
  return `<header><p class="tape">Zwergenplan</p><h1>Zwergenplan in Zahlen</h1>
<p>Was der Zwergenplan für Kinder unter 3 kennt. Das ist nicht alles, was es in einer Stadt gibt: Anbieter, die uns fehlen, fehlen auch hier.</p>
<div class="row tabs" role="tablist" aria-label="Bereich"><button type="button" role="tab" id="t-eltern" aria-controls="p-eltern" aria-selected="true">Für Eltern</button><button type="button" role="tab" id="t-daten" aria-controls="p-daten" aria-selected="false" tabindex="-1">Wie gut sind die Daten?</button></div></header>
<main>
<div id="p-eltern" role="tabpanel" aria-labelledby="t-eltern">
<section><h2>Angebot und Nachfrage</h2>${buttons("Was zählen", "measure", o, [
    ["angebote", "Angebote"],
    ["termine", "Termine"],
  ])}${part("supply")}${demand(z)}</section>
<div class="city">${buttons("Stadt", "city", o, cities)}</div>
<section>${part("districtLead")}
${buttons(
  "Was zählen",
  "scope",
  o,
  [
    ["erreichbar", "Erreichbar"],
    ["stadtteil", "Im Stadtteil"],
  ],
  scopeShown(z, o) ? ' id="scope"' : ' id="scope" hidden',
)}
${buttons(
  "Wegzeit",
  "minutes",
  o,
  REACH_MINUTES.map((m, i): [string, string] => [String(i), `${m} Min.`]),
  minutesShown(z, o) ? ' id="minutes"' : ' id="minutes" hidden',
)}
<div class="two"><div class="map">${part("districtMap")}</div><div><p class="choice"><label for="district">Dein Stadtteil</label><br><select id="district" autocomplete="off" data-part="districtSelect">${districtSelect(z, o)}</select></p><div class="pick" aria-live="polite" data-part="districtPick">${districtPick(z, o)}</div>${part("districtRank")}</div></div>
<p class="m" data-part="districtNote">${districtNote(z, o)}</p></section>
<div class="two">${part("heat", "section")}<section><h2>Was passt zum Alter?</h2><div aria-live="polite" data-part="age">${age(z, o)}</div><p class="choice"><label for="age">Alter deines Kindes in Monaten</label><input type="range" id="age" autocomplete="off" min="0" max="${MAX_AGE}" value="${o.age}"></p></section></div>
${part("topics", "section")}
${part("free", "section")}
</div>
<div id="p-daten" role="tabpanel" aria-labelledby="t-daten">
${lever(z)}${known(z)}${gaps(z)}<div class="two">${dependence(z)}${catalog(z)}</div>${method(z)}
</div>
</main>
<footer><p>Datenstand: ${z.networks.map((n) => `${listed(n.cities)} ${stamp(n.generatedAt)}`).join(", ")}. Gezählt wird, was in der App unter „Entdecken“ steht, also ohne Kurse mit Anmeldung, die schon begonnen haben.</p>
<p>Einwohner: Statistische Landesämter, gerundet${beyond.length > 0 ? `; bei ${listed(beyond)} zählen Angebote aus dem angrenzenden Landkreis mit, Einwohner nur die der Stadt` : ""}. Wegzeit: Fahrpläne von ${[...new Set(z.networks.map((n) => n.timetable))].map(esc).join("; ")}, bearbeitet. Stadtteile: © OpenStreetMap-Mitwirkende. Im Schnitt zählt jede Stadt gleich viel.</p>
<p><a href="${base}">Zum Zwergenplan</a> · <a href="${base}${IMPRINT_PATH}">Impressum</a></p></footer>`;
}
