import { createPublicKey, generateKeyPairSync } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strToU8, zipSync } from "fflate";
import { afterEach, describe, expect, it } from "vitest";
import {
  extractRawPages,
  openArchive,
  PUBLIC_KEY,
  packPages,
  type RawPage,
  saveRawPages,
  sealArchive,
  unpackPages,
} from "./raw-pages.ts";

/** Beide Paare entstehen beim Laden der Datei, nicht unter dem Zeitlimit eines Tests; 2048 Bit genügen hier */
const keyPair = () =>
  generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicKeyEncoding: { type: "spki", format: "pem" },
    privateKeyEncoding: { type: "pkcs8", format: "pem" },
  });
const keys = keyPair();
const otherKeys = keyPair();

const FETCHED = "2026-10-06T03:00:00+02:00";
const base = { provider: "familientreff-beispiel", status: 200 };
const pages: RawPage[] = [
  {
    ...base,
    unit: "seite:https://example.org/kurse?von={von}",
    url: "https://example.org/kurse?von=2026-10-01",
    art: "html",
    finalUrl: "https://example.org/kurse/",
    body: '<a data-kurs="4711" href="/k/4711">Rückbildung für Mütter – 10 × ab 9 €</a>',
  },
  {
    ...base,
    unit: "seite:https://example.org/flyer.pdf",
    url: "https://example.org/flyer.pdf",
    art: "pdf",
    finalUrl: "https://example.org/flyer.pdf",
    body: new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x00, 0xff, 0xfe]),
  },
  {
    ...base,
    unit: "seite:https://api.example/graphql#0a1b2c3d",
    url: "https://api.example/graphql",
    art: "json-api",
    status: 503,
    finalUrl: "https://api.example/graphql",
    body: "",
  },
];

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
function tempDir() {
  const dir = mkdtempSync(join(tmpdir(), "zp-rohseiten-"));
  dirs.push(dir);
  return dir;
}

describe("packPages und unpackPages (Plan 0066, E1)", () => {
  it("hin und zurück: Umlaute, Bytes und leerer Inhalt bleiben, der Index nennt alles außer dem Inhalt", () => {
    const { index, files } = unpackPages(packPages(pages, FETCHED));
    expect(index.fetchedAt).toBe(FETCHED);
    expect(index.pages.map((p) => p.file)).toEqual([
      "0001-familientreff-beispiel.html",
      "0002-familientreff-beispiel.pdf",
      "0003-familientreff-beispiel.json",
    ]);
    expect(index.pages.map(({ file: _, ...rest }) => rest)).toEqual(pages.map(({ body: _, ...rest }) => rest));
    const body = (i: number) => files.get(index.pages[i]?.file ?? "") ?? new Uint8Array([1]);
    expect(new TextDecoder().decode(body(0))).toBe(pages[0]?.body);
    expect([...body(1)]).toEqual([0x25, 0x50, 0x44, 0x46, 0x00, 0xff, 0xfe]);
    expect(body(2)).toHaveLength(0);
  });

  it("was der Abruf darüber hinaus weiß, kommt nicht hinein: Sonst ließe es sich nie wieder öffnen", () => {
    const answer = { ...base, unit: "u", url: "u", art: "html", finalUrl: "u", body: "x", contentType: "text/html" };
    const { index } = unpackPages(packPages([answer], FETCHED));
    expect(index.pages).toEqual([
      { file: "0001-familientreff-beispiel.html", ...base, unit: "u", url: "u", art: "html", finalUrl: "u" },
    ]);
  });

  it("ein Name aus einem fremden Archiv wird nie zum Pfad", () => {
    const entry = { ...base, unit: "u", url: "https://a.example", art: "html", finalUrl: "https://a.example" };
    const zip = (file: string, content = file) =>
      zipSync({
        "index.json": strToU8(JSON.stringify({ fetchedAt: FETCHED, pages: [{ file, ...entry }] })),
        [content]: strToU8("x"),
      });
    expect(() => unpackPages(zip("../../etc/passwd"))).toThrow();
    expect(() => unpackPages(zip("0001-a.html", "../boese.html"))).toThrow(/unerwartete Datei im Archiv/);
    expect(() => unpackPages(zip("0001-a.html", "index.txt"))).toThrow(/unerwartete Datei im Archiv/);
    expect(unpackPages(zip("0001-a.html")).index.pages).toHaveLength(1);
  });

  it("fehlt der Index oder eine Datei, wirft es", () => {
    expect(() => unpackPages(zipSync({ "0001-a.html": strToU8("x") }))).toThrow(/ohne index\.json/);
    const only = zipSync({
      "index.json": strToU8(
        JSON.stringify({
          fetchedAt: FETCHED,
          pages: [{ file: "0001-a.html", ...base, unit: "u", url: "u", art: "html", finalUrl: "u" }],
        }),
      ),
    });
    expect(() => unpackPages(only)).toThrow(/Datei fehlt im Archiv: 0001-a\.html/);
  });
});

describe("sealArchive und openArchive (Plan 0066, E2)", () => {
  const content = strToU8("Seite eines Anbieters ".repeat(1000));
  const sealed = sealArchive(content, keys.publicKey);

  it("nur der private Schlüssel öffnet; im Archiv steht nichts lesbar", () => {
    expect(Buffer.from(openArchive(sealed, keys.privateKey)).equals(Buffer.from(content))).toBe(true);
    expect(Buffer.from(sealed).includes("Anbieter")).toBe(false);
    expect(() => openArchive(sealed, otherKeys.privateKey)).toThrow();
  });

  it("jede Veränderung fällt auf: Kennung, Schlüssel, IV, Prüfsumme und Inhalt", () => {
    const head = 4 + 2 + 256;
    for (const at of [0, 4, 100, head, head + 12, head + 12 + 16, sealed.length - 1]) {
      const changed = Uint8Array.from(sealed);
      changed[at] = (changed[at] ?? 0) ^ 1;
      expect(() => openArchive(changed, keys.privateKey), `Byte ${at}`).toThrow();
    }
  });

  it("abgeschnitten oder fremd: verständlicher Fehler", () => {
    for (const n of [0, 3, 5])
      expect(() => openArchive(sealed.subarray(0, n), keys.privateKey)).toThrow(/Kennung ZPR1/);
    expect(() => openArchive(sealed.subarray(0, 200), keys.privateKey)).toThrow(/abgeschnitten/);
    expect(() => openArchive(sealed.subarray(0, -1), keys.privateKey)).toThrow();
    expect(() => openArchive(strToU8("PK irgendein ZIP"), keys.privateKey)).toThrow(/Kennung ZPR1/);
  });

  it("der öffentliche Schlüssel im Repo ist RSA mit 4096 Bit", () => {
    const pem = readFileSync(PUBLIC_KEY, "utf8");
    expect(pem).toMatch(/^-----BEGIN PUBLIC KEY-----/);
    const key = createPublicKey(pem);
    expect([key.asymmetricKeyType, key.asymmetricKeyDetails?.modulusLength]).toEqual(["rsa", 4096]);
  });
});

describe("saveRawPages und extractRawPages (Plan 0066, E3, E4)", () => {
  function saved(dir: string) {
    const publicKey = join(dir, "pub.pem");
    writeFileSync(publicKey, keys.publicKey);
    writeFileSync(join(dir, "key.pem"), keys.privateKey);
    const file = join(dir, "neu", "seiten.zpr");
    return { file, result: saveRawPages(pages, { file, fetchedAt: FETCHED, publicKey }) };
  }

  it("schreibt samt Ordner, nennt Zahl und Größe, und das Auspacken legt jede Seite ab", () => {
    const dir = tempDir();
    const { file, result } = saved(dir);
    expect(result).toEqual({ pages: 3, bytes: readFileSync(file).byteLength });
    const out = join(dir, "seiten");
    expect(extractRawPages({ file, privateKey: join(dir, "key.pem"), out })).toBe(3);
    expect(readdirSync(out).sort()).toEqual([
      "0001-familientreff-beispiel.html",
      "0002-familientreff-beispiel.pdf",
      "0003-familientreff-beispiel.json",
      "index.json",
    ]);
    expect(readFileSync(join(out, "0001-familientreff-beispiel.html"), "utf8")).toBe(pages[0]?.body);
    expect(JSON.parse(readFileSync(join(out, "index.json"), "utf8")).pages).toHaveLength(3);
  });

  it("packt nur in einen leeren Ordner aus, sonst mischten sich zwei Nächte", () => {
    const dir = tempDir();
    const { file } = saved(dir);
    const out = join(dir, "seiten");
    mkdirSync(out);
    writeFileSync(join(out, "0001-alt.html"), "alt");
    expect(() => extractRawPages({ file, privateKey: join(dir, "key.pem"), out })).toThrow(/nicht leer/);
    expect(readdirSync(out)).toEqual(["0001-alt.html"]);
  });

  it("ein Fehler beim Schreiben oder ein fehlender Schlüssel wirft nicht, sondern steht im Ergebnis", () => {
    const dir = tempDir();
    writeFileSync(join(dir, "datei"), "");
    const file = join(dir, "datei", "seiten.zpr");
    expect(saveRawPages(pages, { file, fetchedAt: FETCHED })).toEqual({
      error: expect.stringMatching(/ENOTDIR|EEXIST/),
    });
    const noKey = saveRawPages(pages, { file: join(dir, "x"), fetchedAt: FETCHED, publicKey: join(dir, "fehlt.pem") });
    expect(noKey).toEqual({ error: expect.stringContaining("ENOENT") });
    expect(existsSync(join(dir, "x"))).toBe(false);
  });
});
