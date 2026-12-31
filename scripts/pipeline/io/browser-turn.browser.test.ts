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
  "/ohne-flaeche": page(`${LIST}<button id="vor" style="all:unset;font-size:0">Nächste Seite</button>`, replacing(2)),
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
  // Seite 3 von 4 scheitert, der Zähler daneben antwortet, und Seite 4 käme wieder
  "/luecke": page(
    LIST + PAGER,
    `$("#vor").onclick = () => { get("/api/zaehler"); at++;
      get("/api/kurse?seite=" + (at === 3 ? 500 : at)).then(
        (t) => (list.innerHTML = t), () => (list.innerHTML = "<li>Fehler beim Laden</li>")); };`,
  ),
  // Die obere Leiste verschwindet auf ihrer letzten Seite, die untere hat eine eigene Liste
  "/obere-verschwindet": page(
    `<ul id="a">${course(1)}</ul>${PAGER.replace("vor", "va")}<ul id="b">${course(4)}</ul>
     <ul class="pagination"><li><button>1</button></li><li><button>2</button></li></ul>`,
    `$("#va").onclick = async () => { $("#a").innerHTML = await get("/api/kurse?seite=" + ++at);
       if (at === 3) $("#va").closest("ul").remove(); };
     for (const b of document.querySelectorAll(".pagination:last-of-type button")) if (b.id !== "va") b.onclick = async () => {
       $("#b").innerHTML = await get("/api/kurse?seite=" + (3 + Number(b.textContent))); };`,
  ),
  // Baut sich jede halbe Sekunde neu auf, während der Lauf auf den Host wartet
  "/baut-neu": page(
    `<div id="alles"></div>`,
    `const build = (t) => { $("#alles").innerHTML = "<ul>" + t + '</ul><ul class="pagination"><li><button id="vor">›</button></li></ul>';
       $("#vor").onclick = async () => { if (at < 3) build(await get("/api/kurse?seite=" + ++at)); }; };
     build("${course(1)}"); setInterval(() => build($("#alles ul").innerHTML), 500);`,
  ),
  "/fehlerseite": page(
    `${LIST}<div class="pagination">${MORE}</div>`,
    `$("#mehr").onclick = async () => { list.innerHTML = await get("/api/kurse?seite=2");
      $("#mehr").outerHTML = '<a href="/fehlerseite?page=3">Nächste Seite</a>'; };`,
  ),
  "/haengt-beim-laden": page(LIST + PAGER, "setTimeout(() => { for (;;); }, 50);"),
  "/platz": page(LIST + PAGER, replacing(3)),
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
  "/dienst": page(
    LIST + PAGER,
    `navigator.serviceWorker?.register("/dienst.js");
     $("#vor").onclick = async () => { list.innerHTML = await get("/verboten/dienst"); };`,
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
const answer = (req: IncomingMessage): { status?: number; body: string; delayMs?: number; type?: string } => {
  const url = new URL(req.url ?? "/", "http://x");
  const n = Number(url.searchParams.get("seite") ?? 0);
  if (url.pathname === "/api/kurse") return n > NAMES.length ? { status: n, body: "kaputt" } : { body: course(n) };
  if (url.pathname === "/dienst.js")
    return {
      type: "text/javascript",
      body: `self.addEventListener("activate", (e) => e.waitUntil(clients.claim()));
        self.addEventListener("fetch", (e) => e.respondWith(fetch(e.request)));`,
    };
  if (url.pathname === "/api/langsam") return { body: course(n || 1), delayMs: n ? 4000 : 700 };
  if (url.search === "?page=3" && url.pathname === "/fehlerseite")
    return { status: 404, body: page("<p>Nicht gefunden</p>", `get("/api/zaehler");`) };
  const found = SITE[`${url.pathname}${url.search}`];
  return found ? { body: found } : { body: "gezählt" };
};
const server = createServer((req, res) => {
  seen.push(`${req.method} ${req.url}`);
  const { status = 200, body, delayMs = 0, type = "text/html" } = answer(req);
  setTimeout(() => {
    res.writeHead(status, { "content-type": `${type}; charset=utf-8` });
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
  const kept: string[] = [];
  const r = await fetchInputs(planFetch([owner], { today: TODAY }), [owner], TODAY, {
    keep: ({ art, body }) => void (art === "browser" && kept.push(String(body))),
    // Der einfache Abruf sieht die erste Seite und eine Leiste, die er nicht versteht
    fetchOne: async (task) => ({ url: task.url, art: "html", ok: true, ms: 1, text, list: { more: true } }),
    session,
  });
  const unit = r.inputs["verein"]?.units[0];
  const { pages = 0, end, reason } = unit?.ended ?? {};
  return {
    kept,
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
    // Der einfache Abruf sah hier noch keinen Kurs, deshalb zählt auch der erste Stand im Browser
    ["die Seite baut sich laufend neu auf", "/baut-neu", 3, 4],
    ["die Leiste läuft im Kreis", "/kreis", 3, 3],
    ["der Link kommt erst nach dem Klick", "/link-danach", 3, 3],
    ["ein Knopf führt auf eine andere Seite", "/fremd", 2, 2],
  ])("%s", async (_, path, count, pages) => {
    const r = await read(path);
    expect(r.ended).toEqual([pages, "ende", undefined]);
    expect(r.courses).toEqual(NAMES.slice(0, count));
  });

  it("eine Lücke mitten in der Liste ist eine Störung, auch wenn daneben etwas antwortet", async () => {
    const [gap, missing] = await Promise.all([read("/luecke"), read("/fehlerseite")]);
    expect(gap).toMatchObject({ ended: [2, "gestoert", "Seite 3 der Liste: HTTP 500"], courses: NAMES.slice(0, 2) });
    expect(missing.ended).toEqual([2, "gestoert", "Seite 3 der Liste: HTTP 404"]);
  });

  it("verschwindet eine von zwei Leisten, kommt die andere trotzdem ganz dran", async () => {
    const r = await read("/obere-verschwindet");
    expect(r.ended).toEqual([4, "ende", undefined]);
    expect(r.courses.toSorted()).toEqual(NAMES.slice(0, 5).toSorted());
  });

  it("zwei Leisten nacheinander", async () => {
    const r = await read("/zwei-leisten");
    expect(r.ended).toEqual([5, "ende", undefined]);
    expect(r.courses.toSorted()).toEqual(NAMES.toSorted());
  });

  it.each([["/unsichtbar"], ["/durchsichtig"], ["/ohne-flaeche"]])(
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
    const paths = ["/fehler-sofort", "/haengt", "/haengt-beim-laden"];
    const [failed, stuck, loading] = await Promise.all(paths.map(read));
    expect(failed?.ended).toEqual([1, "ohne-weg", "HTTP 500"]);
    expect(stuck?.ended).toEqual([1, "ohne-weg", "Die Seite antwortet nicht mehr"]);
    expect(loading?.ended).toEqual([1, "ohne-weg", "Die Seite antwortet nicht mehr"]);
  });

  it("ein neues Fenster lädt nicht einmal", async () => {
    expect((await read("/fenster")).ended).toEqual([2, "ende", undefined]);
    expect(seen.filter((r) => r.includes("neues-fenster"))).toEqual([]);
  });

  it("ein Service Worker umgeht die Sperre nicht", async () => {
    expect((await read("/dienst")).ended).toEqual([1, "ohne-weg", "robots.txt sperrt /verboten"]);
    expect(seen.filter((r) => r.includes("/verboten/dienst"))).toEqual([]);
  });

  it("nie wird ein Formular abgesendet, auch nicht per Skript", async () => {
    const r = await read("/formular");
    expect(r.ended).toEqual([1, "ohne-weg", "Der Knopf sendet ein Formular ab"]);
    expect(seen.filter((r) => r.startsWith("POST"))).toEqual([]);
  });

  it("jeder Klick wartet auf den Platz des Hosts, Nummern stehen nicht im aufgehobenen HTML", async () => {
    const r = await read("/platz");
    // Öffnen, zwei Seiten und der Klick ohne Wirkung
    expect(slots.filter((p) => p === "/platz")).toHaveLength(4);
    expect(r.kept).toHaveLength(3);
    expect(r.kept.join()).not.toContain("data-zp");
  });
});
