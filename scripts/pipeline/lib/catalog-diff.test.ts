import { describe, expect, it } from "vitest";
import { catalogDiff } from "./catalog-diff.ts";

const a = { id: "a", name: "A", venues: [{ id: "a", geo: { lat: 1, lon: 2 } }] };
const b = { id: "b", name: "B", notes: ["x"] };

describe("catalogDiff (Plan 0032, E7 G2)", () => {
  it("unverändert: ok, nichts neu", () => {
    expect(catalogDiff([a, b], [a, b])).toEqual({ ok: true, added: [], appended: [] });
  });

  it("neue Einträge am Ende: ok mit ihren IDs", () => {
    const c = { id: "c", name: "C" };
    const d = { id: "d", name: "D" };
    expect(catalogDiff([a, b], [a, b, c, d])).toEqual({ ok: true, added: ["c", "d"], appended: [] });
  });

  it("neuer Eintrag: jede Terminseite braucht auto, sonst erschiene alles ungeprüft (Plan 0098, D4)", () => {
    const page = { url: "https://example.org/kurse", kind: "html", use: "termine" };
    const contact = { url: "https://example.org/kontakt", kind: "html", use: "kontakt" };
    const good = { id: "c", programme: [{ ...page, auto: "2027-01-05" }, contact] };
    expect(catalogDiff([a], [a, good])).toMatchObject({ ok: true, added: ["c"] });
    const r = catalogDiff([a], [a, { id: "c", programme: [...good.programme, page] }]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join()).toMatch(/^c: Terminseite ohne auto/);
  });

  it("Schlüsselreihenfolge zählt nicht, Werte schon", () => {
    expect(catalogDiff([a], [{ name: "A", venues: a.venues, id: "a" }])).toEqual({ ok: true, added: [], appended: [] });
  });

  it("geändertes Feld eines bestehenden Eintrags bricht ab", () => {
    const r = catalogDiff([a, b], [a, { ...b, name: "B neu" }]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join()).toMatch(/b.*geändert/);
  });

  it("verschachtelte Änderung (Koordinate) bricht ab", () => {
    const moved = { ...a, venues: [{ id: "a", geo: { lat: 1, lon: 3 } }] };
    expect(catalogDiff([a], [moved]).ok).toBe(false);
  });

  it("neue Notiz an einem bestehenden Eintrag bricht ab", () => {
    expect(catalogDiff([b], [{ ...b, notes: ["x", "y"] }]).ok).toBe(false);
  });

  it("entfernter Eintrag bricht ab", () => {
    const r = catalogDiff([a, b], [a]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join()).toMatch(/b.*entfernt/);
  });

  it("umsortierte Einträge brechen ab", () => {
    expect(catalogDiff([a, b], [b, a]).ok).toBe(false);
  });

  it("neuer Eintrag mit vorhandener ID bricht ab", () => {
    const r = catalogDiff([a, b], [a, b, { id: "a", name: "A2" }]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join()).toMatch(/doppelt/);
  });

  it("neuer Eintrag ohne ID bricht ab", () => {
    expect(catalogDiff([a], [a, { name: "ohne" }]).ok).toBe(false);
  });

  it("kein Array: bricht ab", () => {
    expect(catalogDiff([a], { a }).ok).toBe(false);
    expect(catalogDiff(null, [a]).ok).toBe(false);
  });
});

describe("catalogDiff mit allowProgrammeAppend (Plan 0049, E3: nur der Pflegelauf)", () => {
  const page = (url: string) => ({ url, kind: "html", use: "termine", auto: "2026-11-01" });
  const p = {
    id: "p",
    role: "anbieter",
    name: "P",
    programme: [{ url: "https://example.org/a", kind: "html", use: "termine", hint: "nur mit Baby" }],
  };
  const q = { id: "q", role: "anbieter", name: "Q", programme: [page("https://example.org/q")] };
  const allow = { allowProgrammeAppend: true };
  const withPages = (e: typeof p | typeof q, ...extra: object[]) => ({ ...e, programme: [...e.programme, ...extra] });

  it("Anhang am Ende von programme: ok, appended nennt Anbieter und URLs", () => {
    const after = [
      withPages(p, page("https://example.org/b"), { ...page("https://example.org/c"), render: "browser" }),
      q,
    ];
    expect(catalogDiff([p, q], after, allow)).toEqual({
      ok: true,
      added: [],
      appended: [{ id: "p", urls: ["https://example.org/b", "https://example.org/c"] }],
    });
  });

  it("ohne die Option ist jeder Anhang ein Fehler (Entdecken, dryRunCatalogIssues)", () => {
    const r = catalogDiff([p], [withPages(p, page("https://example.org/b"))]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join()).toMatch(/p: geändert/);
  });

  it("Fehler auch mit Option: Änderung, Umsortierung, Entfernen einer Seite, Änderung neben dem Anhang", () => {
    const b = page("https://example.org/b");
    const changed = { ...p, programme: [{ ...p.programme[0], hint: "anders" }, b] };
    const reordered = { ...p, programme: [b, ...p.programme] };
    const removed = { ...p, programme: [b] };
    const renamed = { ...withPages(p, b), name: "P neu" };
    for (const e of [changed, reordered, removed, renamed]) expect(catalogDiff([p], [e], allow).ok).toBe(false);
  });

  it("Fehler mit Option: Anhang mit hint, request oder fremdem Schlüssel, ohne use: termine oder auto", () => {
    const base = page("https://example.org/b");
    for (const extra of [
      { ...base, hint: "x" },
      { ...base, request: { method: "GET" } },
      { ...base, blocked: "robots.txt" },
      { ...base, use: "verfuegbarkeit" },
      { url: "https://example.org/b", use: "termine", auto: "2026-11-01" },
      { url: "https://example.org/b", kind: "html", use: "termine" },
    ]) {
      const r = catalogDiff([p], [withPages(p, extra)], allow);
      expect(r.ok, JSON.stringify(extra)).toBe(false);
      if (!r.ok) expect(r.errors.join()).toMatch(/p: Anhang/);
    }
  });

  it("Fehler mit Option: Anhang an Verzeichnis, coveredBy oder skipCrawl", () => {
    const b = page("https://example.org/b");
    for (const e of [
      { ...p, role: "verzeichnis" },
      { ...p, coveredBy: "q" },
      { ...p, skipCrawl: "ruht" },
    ]) {
      const r = catalogDiff([e], [withPages(e as typeof p, b)], allow);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.errors.join()).toMatch(/p: Anhang nur an gecrawlte Anbieter/);
    }
  });

  it("neue Einträge am Ende bleiben mit Option erlaubt und stehen in added", () => {
    const c = { id: "c", name: "C" };
    expect(catalogDiff([p], [p, c], allow)).toEqual({ ok: true, added: ["c"], appended: [] });
  });
});
