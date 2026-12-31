import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Anbieter } from "../../../src/domain/schema.ts";
import { programmeText } from "../lib/fetch.ts";
import { planFetch } from "../lib/select.ts";
import { browserSession } from "./browser.ts";
import { fetchInputs } from "./fetch-inputs.ts";
import { RobotsError } from "./http.ts";

/**
 * Listen hinter einem Knopf mit echtem Chromium (Plan 0103, E9, Test 7): Sichtbarkeit, Klick, Abwarten und Sperren lassen
 * sich nicht nachbauen. Der Server ist lokal, die Seiten sind erfunden; gelesen wird auf dem Weg des Nachtlaufs.
 */
const TODAY = "2027-01-04";
const NAMES = ["Turnen", "Singen", "Malen", "Tanzen", "Kochen", "Basteln"];
const course = (n: number) => `<li>${NAMES[n - 1]}, 1${n}.01.2027, ${8 + n}:00 Uhr</li>`;
const page = (
  body: string,
  script = "",
) => `<!doctype html><html lang="de"><head><title>Verein</title></head><body><main>
  <h1>Unsere Kurse</h1>${body}</main><script>
  const $ = (s) => document.querySelector(s);
  const list = $("#liste");
  const get = (url) => fetch(url).then((r) => (r.ok ? r.text() : Promise.reject(new Error("HTTP " + r.status))));
  let at = 1;
  ${script}</script></body></html>`;
const LIST = `<ul id="liste">${course(1)}</ul>`;
const PAGER = `<ul class="pagination"><li><button id="vor">›</button></li></ul>`;
const MORE = `<button id="mehr">Weitere Termine laden</button>`;
/** „›“ holt die nächste von `last` Seiten und ersetzt die Liste; auf der letzten bewirkt es nichts */
const replacing = (last: number, api = "/api/kurse?seite=") =>
  `$("#vor").onclick = async () => { if (at < ${last}) list.innerHTML = await get("${api}" + ++at); };`;

const SITE: Record<string, string> = {
  "/ersetzen": page(
    `${LIST}<ul class="pagination"><li><button>1</button></li><li><button>2</button></li><li><button>3</button></li></ul>`,
    `for (const b of document.querySelectorAll("button")) b.onclick = async () => {
      list.innerHTML = await get("/api/kurse?seite=" + b.textContent); };`,
  ),
  "/anhaengen": page(
    `${LIST}<p id="zahl">1 von 4 Kursen</p>${MORE}<p>Vereinsheim, Hauptstraße 1</p>`,
    `$("#mehr").onclick = async () => {
      list.insertAdjacentHTML("beforeend", await get("/api/kurse?seite=" + ++at));
      $("#zahl").textContent = at + " von 4 Kursen";
      if (at === 4) $("#mehr").remove(); };`,
  ),
  "/zwei-leisten": page(
    `<ul id="a">${course(1)}</ul>${PAGER.replace("vor", "va")}<ul id="b">${course(4)}</ul>${PAGER.replace("vor", "vb")}`,
    `$("#va").onclick = async () => { if (at < 3) $("#a").innerHTML = await get("/api/kurse?seite=" + ++at); };
     let bt = 4;
     $("#vb").onclick = async () => { if (bt < 6) $("#b").innerHTML = await get("/api/kurse?seite=" + ++bt); };`,
  ),
  "/erster-ohne-wirkung": page(
    `<button>Weitere Termine laden</button>${LIST}<button id="mehr">Mehr anzeigen</button>`,
    `$("#mehr").onclick = async () => { list.innerHTML += await get("/api/kurse?seite=2"); $("#mehr").remove(); };`,
  ),
  "/cookie": page(
    `${LIST}${PAGER}<div style="position:fixed;inset:0;background:white;z-index:9">Cookies <button>Alle akzeptieren</button></div>`,
    replacing(2),
  ),
  "/unsichtbar": page(`${LIST}<div style="display:none">${PAGER}</div>`, replacing(2)),
  "/durchsichtig": page(`${LIST}<div style="opacity:0">${PAGER}</div>`, replacing(2)),
  "/aufklappen": page(
    `<ul>${course(1)}</ul><ul id="liste" style="display:none">${course(2)}${course(3)}</ul>${MORE}`,
    `$("#mehr").onclick = () => { list.style.display = ""; $("#mehr").textContent = "Weniger anzeigen"; };`,
  ),
  "/karten": page(
    `<ul id="liste">${course(1)}${course(2)}</ul>${"<div><button>Mehr anzeigen</button></div>".repeat(12)}`,
    `document.querySelectorAll("button").forEach((b, i) => (b.onclick = () => {
      b.outerHTML = "<p>Beschreibung Nummer " + "abcdefghijkl"[i] + " ohne Termin</p>"; }));`,
  ),
  "/langsam": page(LIST + PAGER, replacing(2, "/api/langsam?seite=")),
  "/fehler": page(
    LIST + PAGER,
    `$("#vor").onclick = () => get("/api/kurse?seite=" + (++at < 3 ? 2 : 500)).then(
      (t) => (list.innerHTML = t), () => (list.innerHTML = "<li>Fehler beim Laden</li>"));`,
  ),
  "/fehler-sofort": page(
    LIST + PAGER,
    `$("#vor").onclick = () => get("/api/kurse?seite=500").catch(() => (list.innerHTML = "<li>Fehler beim Laden</li>"));`,
  ),
  "/sperrseite": page(
    LIST + PAGER,
    `$("#vor").onclick = async () => { const t = await get("/api/kurse?seite=" + ++at);
      if (at < 3) list.innerHTML = t; else document.body.innerHTML = "<h1>Just a moment...</h1>"; };`,
  ),
  "/verboten-danach": page(
    LIST + PAGER,
    `$("#vor").onclick = async () => { list.innerHTML = await get(++at < 3 ? "/api/kurse?seite=2" : "/verboten/liste"); };`,
  ),
  "/statistik": page(
    LIST + PAGER,
    `$("#vor").onclick = async () => { get("/verboten/zaehler").catch(() => 0); get("/api/zaehler");
      if (at < 3) list.innerHTML = await get("/api/kurse?seite=" + ++at); };`,
  ),
  "/nachfragen": page(LIST + PAGER, `const ask = () => get("/api/langsam?frage=1").then(ask); ask();${replacing(3)}`),
  "/kreis": page(
    LIST + PAGER,
    `$("#vor").onclick = async () => { at = (at % 3) + 1; list.innerHTML = await get("/api/kurse?seite=" + at); };`,
  ),
  "/link-danach": page(
    `${LIST}<div class="pagination">${MORE}</div>`,
    `$("#mehr").onclick = async () => { list.innerHTML = await get("/api/kurse?seite=2");
      $("#mehr").outerHTML = '<a href="/link-danach?page=3">Nächste Seite</a>'; };`,
  ),
  "/link-danach?page=3": page(`<ul>${course(3)}</ul>`),
  "/fremd": page(`<button onclick="location.href='/blog'">Weitere Termine laden</button>${LIST}${PAGER}`, replacing(2)),
  "/fenster": page(
    `<button onclick="window.open('/neues-fenster')">Weitere Termine laden</button>${LIST}${PAGER}`,
    replacing(2),
  ),
  "/haengt": page(`${LIST}<button onclick="for (;;);">Weitere Termine laden</button>`),
  "/formular": page(
    `<form method="post" action="/senden">${LIST}<button>Weitere Termine laden</button></form>
     <form id="f" method="post" action="/senden"></form><a href="javascript:void document.forms.f.submit()">Mehr anzeigen</a>`,
  ),
  "/blog": page("<p>Unser Blog, 20.01.2027, 10:00 Uhr</p>"),
};

let base = "";
const seen: string[] = [];
const answer = (req: IncomingMessage): { status?: number; body: string; delayMs?: number } => {
  const url = new URL(req.url ?? "/", "http://x");
  const n = Number(url.searchParams.get("seite") ?? 0);
  if (url.pathname === "/api/kurse") return n > NAMES.length ? { status: n, body: "kaputt" } : { body: course(n) };
  if (url.pathname === "/api/langsam") return { body: course(n || 1), delayMs: n ? 4000 : 700 };
  const found = SITE[`${url.pathname}${url.search}`];
  return found ? { body: found } : { body: "gezählt" };
};
const server = createServer((req, res) => {
  seen.push(`${req.method} ${req.url}`);
  const { status = 200, body, delayMs = 0 } = answer(req);
  setTimeout(() => {
    res.writeHead(status, { "content-type": "text/html; charset=utf-8" });
    res.end(body);
  }, delayMs);
});
const slots: string[] = [];
const session = browserSession({
  resolve: async (url) => url,
  check: async (url) => {
    if (new URL(url).pathname.startsWith("/verboten")) throw new RobotsError("robots.txt sperrt /verboten", "gesperrt");
  },
  slot: async (url, fn) => {
    slots.push(new URL(url).pathname);
    return fn();
  },
});
beforeAll(async () => {
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  await session.close();
  server.closeAllConnections();
  await new Promise((done) => server.close(done));
});

const read = async (path: string) => {
  const url = `${base}${path}`;
  const owner: Anbieter = {
    id: "verein",
    publicId: "vere1n00",
    role: "anbieter",
    region: "nuernberg",
    name: "Verein",
    url,
    programme: [{ url, kind: "html", use: "termine" }],
    availability: { shown: "nein" },
    verified: TODAY,
    venues: [],
  };
  const text = programmeText("html", SITE[path] ?? "", url);
  const r = await fetchInputs(planFetch([owner], { today: TODAY }), [owner], TODAY, {
    // Der einfache Abruf sieht die erste Seite und eine Leiste, die er nicht versteht
    fetchOne: async (task) => ({ url: task.url, art: "html", ok: true, ms: 1, text, list: { more: true } }),
    session,
  });
  const unit = r.inputs["verein"]?.units[0];
  const { pages = 0, end, reason } = unit?.ended ?? {};
  return {
    // Beim Anhängen steht vor dem Neuen ein Stück des Alten (E6)
    courses: [...new Set([...(unit?.text ?? "").matchAll(/(\p{L}+), 1\d\.01\.2027/gu)].map((m) => m[1]))],
    ended: [pages, end, reason],
    text: unit?.text ?? "",
  };
};

describe.concurrent("Listen hinter einem Knopf, mit Chromium (Plan 0103, E9)", () => {
  it.each<[string, string, number, number]>([
    ["die Seitenzahl ersetzt die Liste", "/ersetzen", 3, 3],
    ["der Knopf hängt an und verschwindet am Ende", "/anhaengen", 4, 4],
    ["der erste Knopf bewirkt nichts, der zweite ist der richtige", "/erster-ohne-wirkung", 2, 2],
    ["der Knopf klappt nur auf, was schon im Text steht", "/aufklappen", 3, 1],
    ["der Knopf liegt unter einem Cookie-Hinweis", "/cookie", 2, 2],
    ["die Antwort braucht vier Sekunden", "/langsam", 2, 2],
    ["nebenher eine gesperrte Statistik", "/statistik", 3, 3],
    ["die Seite fragt ohne Pause nach", "/nachfragen", 3, 3],
    ["die Leiste läuft im Kreis", "/kreis", 3, 3],
    ["der Link kommt erst nach dem Klick", "/link-danach", 3, 3],
    ["ein Knopf führt auf eine andere Seite", "/fremd", 2, 2],
  ])("%s", async (_, path, count, pages) => {
    const r = await read(path);
    expect(r.ended).toEqual([pages, "ende", undefined]);
    expect(r.courses).toEqual(NAMES.slice(0, count));
  });

  it("zwei Leisten nacheinander", async () => {
    const r = await read("/zwei-leisten");
    expect(r.ended).toEqual([5, "ende", undefined]);
    expect(r.courses.toSorted()).toEqual(NAMES.toSorted());
  });

  it.each([["/unsichtbar"], ["/durchsichtig"]])(
    "ein Knopf, den man nicht sieht, wird nicht gedrückt: %s",
    async (path) => {
      expect((await read(path)).ended).toEqual([1, "ohne-weg", "Knopf nicht sichtbar"]);
    },
  );

  it("ein Knopf je Karte: nach zweien ohne neuen Termin ist Schluss", async () => {
    const r = await read("/karten");
    expect(r.ended).toEqual([1, "ohne-weg", "10 Knöpfe „mehr anzeigen“ nicht gedrückt"]);
  });

  it("nach dem ersten Erfolg heißen Fehler, was sie sind, und das Gelesene bleibt", async () => {
    const [failed, wall, banned] = await Promise.all([read("/fehler"), read("/sperrseite"), read("/verboten-danach")]);
    expect(failed).toMatchObject({ ended: [2, "gestoert", "Seite 3 der Liste: HTTP 500"], courses: NAMES.slice(0, 2) });
    expect(wall.ended.slice(0, 2)).toEqual([2, "gestoert"]);
    expect(banned.ended).toEqual([2, "gesperrt", "Seite 3 der Liste: robots.txt sperrt /verboten"]);
  });

  it("davor heißt jeder Fehler `ohne-weg`, auch bei einer Seite, die nicht mehr antwortet", async () => {
    const [failed, stuck] = await Promise.all([read("/fehler-sofort"), read("/haengt")]);
    expect(failed.ended).toEqual([1, "ohne-weg", "HTTP 500"]);
    expect(stuck.ended).toEqual([1, "ohne-weg", "Die Seite antwortet nicht mehr"]);
  });

  it("ein neues Fenster lädt nicht einmal", async () => {
    expect((await read("/fenster")).ended).toEqual([2, "ende", undefined]);
    expect(seen.filter((r) => r.includes("neues-fenster"))).toEqual([]);
  });

  it("nie wird ein Formular abgesendet, auch nicht per Skript", async () => {
    const r = await read("/formular");
    expect(r.ended).toEqual([1, "ohne-weg", "Der Knopf sendet ein Formular ab"]);
    expect(seen.filter((r) => r.startsWith("POST"))).toEqual([]);
  });

  it("jeder Klick wartet auf den Platz des Hosts, Nummern stehen nicht im Text", async () => {
    const before = slots.filter((p) => p === "/ersetzen").length;
    const r = await read("/ersetzen");
    expect(slots.filter((p) => p === "/ersetzen").length - before).toBeGreaterThanOrEqual(3);
    expect(r.text).not.toContain("data-zp");
  });
});
