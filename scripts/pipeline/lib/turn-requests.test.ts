import { describe, expect, it } from "vitest";
import { requestLog, type SeenRequest, sourceOf } from "./turn-requests.ts";

const HOST = "https://verein.example.org";
type State = SeenRequest["state"];

/** Eine Seite, die nacheinander anfragt; `ask` gibt die Anfrage zurück, `end` beendet sie */
function browser() {
  const requests: SeenRequest[] = [];
  const log = requestLog(requests);
  const end = (r: SeenRequest, state: State) => void Object.assign(r, { state, endedAt: requests.length });
  const ask = (path: string, state: State = "beantwortet", over: Partial<SeenRequest> = {}) => {
    const r: SeenRequest = { url: `${HOST}${path}`, method: "GET", isMove: false, state: "offen", ...over };
    requests.push(r);
    if (state !== "offen") end(r, state);
    return r;
  };
  const click = (...asked: Array<[string, State?]>) => {
    log.begin();
    return asked.map(([path, state]) => ask(path, state));
  };
  return { log, ask, end, click, failed: (isFresh = false) => log.failed(isFresh)?.url.slice(HOST.length) };
}

describe("sourceOf: welche Anfragen an dieselbe Stelle gehen (Plan 0103, E4)", () => {
  const of = (path: string, over: Partial<SeenRequest> = {}) =>
    sourceOf({ url: `${HOST}${path}`, method: "GET", ...over });
  const post = (body: string) => of("/wp-admin/admin-ajax.php", { method: "POST", body });

  it("Seite 2 und 3 sind eine Stelle: Zahl im Pfad, in der Abfrage, als Kennung", () => {
    expect(of("/api/kurse/2")).toBe(of("/api/kurse/3"));
    expect(of("/api?seite=2&von=2027-01-04")).toBe(of("/api?seite=3&von=2027-02-01"));
    expect(of("/api?nach=ey4Kx9")).toBe(of("/api?nach=Zz81bQ"));
  });

  it("„mehr laden“ und ein Zähler sind zwei, auch an derselben Adresse", () => {
    expect(post("action=mehr_laden&seite=2")).toBe(post("action=mehr_laden&seite=3"));
    expect(post("action=mehr_laden&seite=2")).not.toBe(post("action=zaehler"));
    expect(post('{"operationName":"Kurse","variables":{"p":2}}')).toBe(
      post('{"operationName":"Kurse","variables":{"p":3}}'),
    );
    expect(post('{"operationName":"Kurse"}')).not.toBe(post('{"operationName":"Statistik"}'));
    const part = (action: string) => `--x\r\nContent-Disposition: form-data; name="action"\r\n\r\n${action}\r\n--x--`;
    expect(post(part("mehr"))).not.toBe(post(part("zaehler")));
    expect(of("/api")).not.toBe(of("/api", { method: "POST" }));
  });

  it("ein kaputter Inhalt wirft nicht", () => {
    expect(post("{kaputt")).toBe(post("[1"));
  });
});

describe("requestLog: Kam die Liste, oder fehlte etwas? (Plan 0103, E4)", () => {
  it("die Liste scheitert, ein Zähler antwortet: gestört, auch wenn die Seite jetzt anders aussieht", () => {
    const b = browser();
    b.click(["/liste?s=2"], ["/zaehler"]);
    b.log.learn(true);
    for (const state of ["gescheitert", "gesperrt", "offen", "abgebrochen"] as const) {
      b.click(["/liste?s=3", state], ["/zaehler"]);
      expect(b.failed()).toBe("/liste?s=3");
    }
  });

  it("schon beim ersten Klick, solange nichts Neues dasteht", () => {
    const b = browser();
    b.click(["/liste?s=2", "gescheitert"], ["/zaehler"]);
    expect(b.failed()).toBe("/liste?s=2");
  });

  it("scheitert eine von zwei Quellen, zählt das auch neben neuen Terminen", () => {
    const b = browser();
    b.click(["/kurse?s=2"], ["/treffs?s=2"]);
    b.log.learn(true);
    b.click(["/kurse?s=3"], ["/treffs?s=3", "gescheitert"]);
    expect(b.failed(true)).toBe("/treffs?s=3");
  });

  it("was bei neuen Terminen fehlte, stört auch beim letzten Klick nicht", () => {
    const b = browser();
    b.click(["/liste?s=2"], ["/statistik", "gesperrt"], ["/chat", "offen"]);
    expect(b.failed(true)).toBeUndefined();
    b.log.learn(true);
    b.click(["/statistik", "gesperrt"], ["/chat", "offen"]);
    expect([b.failed(), b.log.isWaiting()]).toEqual([undefined, false]);
  });

  it("nur bei neuen Terminen: Sonst war es vielleicht die Liste", () => {
    const b = browser();
    b.click(["/liste?s=2", "gescheitert"]);
    b.log.learn(false);
    b.click(["/liste?s=3", "gescheitert"]);
    expect(b.failed()).toBe("/liste?s=3");
  });

  it("kommt die Liste erst beim zweiten Klick vom Server, wartet er auf sie", () => {
    const b = browser();
    b.click(["/zaehler"]);
    b.log.learn(true);
    const [list] = b.click(["/liste?s=3", "offen"], ["/zaehler"]);
    expect(b.log.isWaiting()).toBe(true);
    if (list) b.end(list, "beantwortet");
    b.log.learn(true);
    b.click(["/liste?s=4", "gescheitert"], ["/zaehler"]);
    expect(b.failed()).toBe("/liste?s=4");
  });

  it("eine spätere Antwort derselben Stelle macht es wett, eine frühere nicht", () => {
    const b = browser();
    b.click(["/liste?s=2", "gescheitert"], ["/liste?s=2"]);
    expect(b.failed()).toBeUndefined();
    b.click(["/liste?s=2"], ["/liste?s=3", "gescheitert"]);
    expect(b.failed()).toBe("/liste?s=3");
  });

  it("wer dauernd dasselbe fragt, hält niemanden auf, auch mit Zeitstempel", () => {
    const b = browser();
    b.click(["/neues?_=1767560000001"], ["/neues?_=1767560000002"]);
    b.log.learn(true);
    b.ask("/neues?_=1767560000003", "offen");
    expect([b.failed(), b.log.isWaiting(), b.log.hosts()]).toEqual([undefined, false, []]);
  });

  it("eine Liste, die bei jedem Klick dasselbe fragt, ist keine solche", () => {
    const b = browser();
    for (let n = 0; n < 4; n++) {
      b.click(["/weiter"]);
      b.log.learn(true);
    }
    b.click(["/weiter", "gescheitert"]);
    expect(b.failed()).toBe("/weiter");
  });

  it("nennt je Host eine Adresse und das Dokument, das zuletzt laden sollte", () => {
    const b = browser();
    b.click(["/liste?s=2"], ["/liste?s=3"]);
    b.ask("", "beantwortet", { url: "https://kurse.example.net/api" });
    b.log.learn(false);
    expect(b.log.hosts()).toEqual([`${HOST}/liste?s=2`, "https://kurse.example.net/api"]);
    expect(b.log.move()).toBeUndefined();
    b.ask("/a", "gescheitert", { isMove: true });
    b.ask("/b", "beantwortet", { isMove: true });
    expect(b.log.move()?.url).toBe(`${HOST}/b`);
  });
});
