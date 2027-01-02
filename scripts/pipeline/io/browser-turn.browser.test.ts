import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Anbieter } from "../../../src/domain/schema.ts";
import { programmeText } from "../lib/fetch.ts";
import { planFetch } from "../lib/select.ts";
import { browserSession } from "./browser.ts";
import { fetchInputs } from "./fetch-inputs.ts";
import { isHostShut, RobotsError, resumeHost } from "./http.ts";
import { startRecording, stopRecording } from "./recording.ts";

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

/** Wie `replacing(2)`, aber die Kurse stehen erst `ms` nach der Antwort da */
const late = (ms: number, api: string, first = "") =>
  `$("#vor").onclick = async () => { if (at > 1) return; at++; ${first}
     const t = await get("${api}" + 2); setTimeout(() => (list.innerHTML = t), ${ms}); };`;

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
  "/erst-aufklappen": page(
    `<ul>${course(1)}</ul><ul id="liste" style="display:none">${course(2)}</ul><button id="mehr">Mehr anzeigen</button>`,
    `$("#mehr").onclick = async () => {
      if (list.style.display) { list.style.display = ""; $("#mehr").textContent = "Weitere Termine laden"; }
      else if (at < 4) list.insertAdjacentHTML("beforeend", await get("/api/kurse?seite=" + (at = Math.max(at, 2) + 1))); };`,
  ),
  "/karten": page(
    `<ul id="liste">${course(1)}${course(2)}</ul>${"<div><button>Mehr anzeigen</button></div>".repeat(12)}`,
    `document.querySelectorAll("button").forEach((b, i) => (b.onclick = () => {
      b.outerHTML = "<p>Beschreibung Nummer " + "abcdefghijkl"[i] + " ohne Termin</p>"; }));`,
  ),
  "/ohne-knopf": page(
    `${LIST}<div id="mehr" class="mec-load-more-button">Mehr laden</div>`,
    `$("#mehr").onclick = async () => { list.innerHTML += await get("/api/kurse?seite=" + ++at); if (at === 3) $("#mehr").remove(); };`,
  ),
  "/langsam": page(LIST + PAGER, replacing(2, "/api/langsam?seite=")),
  // Erst ausblenden, dann einsetzen: Zwischen Antwort und neuer Liste ruht die Seite
  "/spaet-eingesetzt": page(LIST + PAGER, late(600, "/api/langsam?seite=")),
  "/spaet-geleert": page(LIST + PAGER, late(600, "/api/langsam?seite=", `list.innerHTML = "";`)),
  "/spaet-nach-bildern": page(LIST + PAGER, late(6000, "/api/kurse?seite=")),
  "/andere-ansicht": page(
    LIST + PAGER,
    `$("#vor").onclick = async () => { const t = await get("/api/kurse?seite=" + ++at); if (at > 2) return;
       history.pushState({}, "", "/kurse-ansicht"); list.innerHTML = t; };`,
  ),
  "/fehler": page(
    LIST + PAGER,
    `$("#vor").onclick = () => get("/api/kurse?seite=" + (++at < 3 ? 2 : 500)).then(
      (t) => (list.innerHTML = t), () => (list.innerHTML = "<li>Fehler beim Laden</li>"));`,
  ),
  "/fehler-sofort": page(
    LIST + PAGER,
    `$("#vor").onclick = () => get("/api/kurse?seite=500").catch(() => (list.innerHTML = "<li>Fehler beim Laden</li>"));`,
  ),
  "/zu-viele": page(
    LIST + PAGER,
    `$("#vor").onclick = () => get("/api/zu-viele").catch(() => (list.innerHTML = "<li>Fehler beim Laden</li>"));`,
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
  // Zwei Listen mit gleich beschriftetem Knopf; der erste schaltet sich ab, sobald nichts mehr kommt
  "/zwei-mehr": page(
    `<ul id="a">${course(1)}</ul><button id="ma">Weitere Termine laden</button>
     <ul id="b">${course(4)}</ul><button id="mb">Weitere Termine laden</button>`,
    `const more = (button, ul, from, to) => { let n = from; $(button).onclick = async () => {
       if (n === to) $(button).disabled = true;
       else $(ul).insertAdjacentHTML("beforeend", await get("/api/kurse?seite=" + ++n)); }; };
     more("#ma", "#a", 1, 3); more("#mb", "#b", 4, 6);`,
  ),
  "/zwei-weiter": page(
    `<ul id="a">${course(1)}</ul><button id="va">Nächste Seite</button>
     <ul id="b">${course(4)}</ul><button id="vb">Nächste Seite</button>`,
    `$("#va").onclick = async () => { if (at < 3) $("#a").innerHTML = await get("/api/kurse?seite=" + ++at); };
     let bt = 4;
     $("#vb").onclick = async () => { if (bt < 6) $("#b").innerHTML = await get("/api/kurse?seite=" + ++bt); };`,
  ),
  "/reiter": page(
    `${LIST}${MORE}<div style="display:none"><ul>${course(5)}</ul><button>Weitere Termine laden</button></div>`,
    `$("#mehr").onclick = async () => { list.innerHTML += await get("/api/kurse?seite=" + ++at);
       if (at === 3) $("#mehr").style.display = "none"; };`,
  ),
  // Der Kopf wechselt sofort; auf Seite 3 antwortet die Liste nie
  "/kopf-ohne-liste": page(
    `<p id="kopf">Woche vom 1. Februar 2027</p>${LIST}${PAGER}`,
    `$("#vor").onclick = async () => { at++; $("#kopf").textContent = "Woche vom " + at + ". Februar 2027"; list.innerHTML = "";
       list.innerHTML = await get("/api/kurse?seite=" + (at === 3 ? 99 : at)); };`,
  ),
  // Die Kurse kommen als Skript, nach drei Sekunden
  "/skript": page(
    LIST + PAGER,
    `window.zeige = (t) => { list.innerHTML = t; };
     $("#vor").onclick = () => { if (at === 3) return; const s = document.createElement("script");
       s.src = "/api/skript?callback=zeige&seite=" + ++at; document.body.append(s); };`,
  ),
  "/skript-verboten": page(
    LIST + PAGER,
    `$("#vor").onclick = () => { const s = document.createElement("script");
       s.src = "/verboten/skript?callback=zeige"; document.body.append(s); };`,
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
  // Seite 99 kommt nie, 500 ist ein Fehler des Servers
  if (url.pathname === "/api/kurse" && n === 99) return { body: "", delayMs: 60_000 };
  if (url.pathname === "/api/kurse") return n > NAMES.length ? { status: n, body: "kaputt" } : { body: course(n) };
  if (url.pathname === "/dienst.js")
    return {
      type: "text/javascript",
      body: `self.addEventListener("activate", (e) => e.waitUntil(clients.claim()));
        self.addEventListener("fetch", (e) => e.respondWith(fetch(e.request)));`,
    };
  if (url.pathname === "/api/skript")
    return { type: "text/javascript", body: `zeige(${JSON.stringify(course(n))})`, delayMs: 3000 };
  if (url.pathname === "/api/zu-viele") return { status: 429, body: "Zu viele Anfragen" };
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
/** zeigt im Browser auf den Server: Interne Adressen gelten nie als Website (`isInternalHost`) */
const SITE_HOST = "verein.example.org";
const session = browserSession({
  args: [`--host-resolver-rules=MAP ${SITE_HOST} 127.0.0.1`],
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

const read = async (path: string, origin = base) => {
  const url = `${origin}${path}`;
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
    ["der Knopf klappt nur auf, was schon im Text steht", "/aufklappen", 3, 1],
    ["der Knopf klappt erst auf und lädt dann nach", "/erst-aufklappen", 4, 3],
    ["der Knopf liegt unter einem Cookie-Hinweis", "/cookie", 2, 2],
    ["der Knopf ist ein `div`", "/ohne-knopf", 3, 3],
    ["die Antwort braucht vier Sekunden", "/langsam", 2, 2],
    ["die Kurse stehen erst nach der Antwort da", "/spaet-eingesetzt", 2, 2],
    ["dasselbe, und die Liste ist solange leer", "/spaet-geleert", 2, 2],
    ["die Seite wartet nach der Antwort auf Bilder", "/spaet-nach-bildern", 2, 2],
    ["nebenher eine gesperrte Statistik", "/statistik", 3, 3],
    ["die Seite fragt ohne Pause nach", "/nachfragen", 3, 3],
    // Der einfache Abruf sah hier noch keinen Kurs, deshalb zählt auch der erste Stand im Browser
    ["die Seite baut sich laufend neu auf", "/baut-neu", 3, 4],
    ["die Leiste läuft im Kreis", "/kreis", 3, 3],
    ["der Link kommt erst nach dem Klick", "/link-danach", 3, 3],
    ["die Kurse kommen als Skript", "/skript", 3, 3],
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

  it.each([["/zwei-leisten"], ["/zwei-mehr"], ["/zwei-weiter"]])("zwei Listen nacheinander: %s", async (path) => {
    const r = await read(path);
    expect(r.ended).toEqual([5, "ende", undefined]);
    expect(r.courses.toSorted()).toEqual(NAMES.toSorted());
  });

  it("ein Knopf in einem Reiter, der zu ist, steht im Bericht, auch wenn der andere fertig ist", async () => {
    const r = await read("/reiter");
    expect(r.ended).toEqual([3, "ohne-weg", "Ein Knopf ist nicht sichtbar"]);
    expect(r.courses).toEqual(expect.arrayContaining(NAMES.slice(0, 3)));
  });

  it("wechselt der Klick die Adresse, ohne zu laden, bleibt das Gelesene, und der Bericht nennt es", async () => {
    const r = await read("/andere-ansicht");
    expect(r.ended).toEqual([2, "ohne-weg", "Der Klick wechselte die Ansicht"]);
    expect(r.courses).toEqual(NAMES.slice(0, 2));
  });

  it("wechselt nur der Kopf des Kalenders und die Kurse kommen nicht, ist die Liste gestört", async () => {
    const r = await read("/kopf-ohne-liste");
    expect(r.ended.slice(1)).toEqual(["gestoert", "Seite 4 der Liste: keine Antwort nach dem Klick"]);
    expect(r.courses).toEqual(NAMES.slice(0, 2));
  });

  it.each([["/unsichtbar"], ["/durchsichtig"], ["/ohne-flaeche"]])(
    "ein Knopf, den man nicht sieht, wird nicht gedrückt: %s",
    async (path) => {
      expect((await read(path)).ended).toEqual([1, "ohne-weg", "Ein Knopf ist nicht sichtbar"]);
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

  it("429 auf einen Klick schließt den Host nach einer Pause (Plan 0098, D5.4)", async () => {
    const site = base.replace("127.0.0.1", SITE_HOST);
    resumeHost(site, 0);
    expect((await read("/zu-viele", site)).ended).toEqual([1, "ohne-weg", "HTTP 429"]);
    expect(isHostShut(site)).toBe(true);
  });

  it("davor heißt jeder Fehler `ohne-weg`, auch bei einer Seite, die nicht mehr antwortet", async () => {
    const paths = ["/fehler-sofort", "/haengt", "/haengt-beim-laden"];
    const [failed, stuck, loading] = await Promise.all(paths.map((path) => read(path)));
    expect(failed?.ended).toEqual([1, "ohne-weg", "HTTP 500"]);
    expect(stuck?.ended).toEqual([1, "ohne-weg", "Die Seite antwortet nicht mehr"]);
    expect(loading?.ended).toEqual([1, "ohne-weg", "Die Seite antwortet nicht mehr"]);
  });

  it.each([
    ["bewirkt nichts", "/erster-ohne-wirkung"],
    ["führt auf eine andere Seite", "/fremd"],
  ])("der erste Knopf %s: Der zweite kommt dran, und der Bericht nennt den ersten", async (_, path) => {
    const r = await read(path);
    expect(r.ended).toEqual([2, "ohne-weg", "Ein Knopf zum Nachladen bewirkte nichts"]);
    expect(r.courses).toEqual(NAMES.slice(0, 2));
  });

  it("ein neues Fenster lädt nicht einmal", async () => {
    expect((await read("/fenster")).ended).toEqual([2, "ohne-weg", "Ein Knopf zum Nachladen bewirkte nichts"]);
    expect(seen.filter((r) => r.includes("neues-fenster"))).toEqual([]);
  });

  it("ein Service Worker umgeht die Sperre nicht", async () => {
    expect((await read("/dienst")).ended).toEqual([1, "ohne-weg", "robots.txt sperrt /verboten"]);
    expect(seen.filter((r) => r.includes("/verboten/dienst"))).toEqual([]);
  });

  it("robots.txt gilt auch für Kurse, die als Skript kommen", async () => {
    expect((await read("/skript-verboten")).ended).toEqual([1, "ohne-weg", "robots.txt sperrt /verboten"]);
    expect(seen.filter((r) => r.includes("/verboten/skript"))).toEqual([]);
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

// Für sich allein: Der Mitschnitt gilt für den ganzen Prozess
describe("Mitschnitt (Plan 0104, E11)", () => {
  it("noch einmal gelesen kommt dieselbe Liste ohne eine Anfrage, samt jedem Klick", async () => {
    const dir = mkdtempSync(join(tmpdir(), "zp-mitschnitt-"));
    startRecording(dir);
    try {
      const first = await read("/ersetzen");
      expect(first.courses).toEqual(NAMES.slice(0, 3));
      const asked = seen.length;
      expect(await read("/ersetzen")).toEqual(first);
      expect(seen).toHaveLength(asked);
    } finally {
      stopRecording();
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
