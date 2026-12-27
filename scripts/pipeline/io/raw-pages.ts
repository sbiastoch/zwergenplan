/**
 * Rohseiten (Plan 0066, E1–E4): die Antworten eines Abrufs in ein Archiv packen, es verschlüsseln und zurückholen.
 *
 * Aufgehoben werden ganze Seiten fremder Anbieter. Sie stehen öffentlich im Netz, dieses Repo verbreitet sie aber nicht
 * weiter: Das Artefakt eines öffentlichen Repos kann jeder angemeldete Nutzer laden. Deshalb verschlüsselt der Nachtlauf
 * mit einem öffentlichen Schlüssel (`scripts/pipeline/rohseiten.pub.pem`), und nur wer den privaten hat, kann lesen. Der
 * private liegt beim Nutzer und nirgends sonst. Ein neues Paar (etwa nach Verlust):
 *
 *   openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:4096 -out rohseiten.key.pem
 *   openssl pkey -in rohseiten.key.pem -pubout -out scripts/pipeline/rohseiten.pub.pem
 *
 * Archive davor bleiben mit dem alten privaten Schlüssel lesbar.
 *
 * Format der Datei: `ZPR1` · Länge des verschlüsselten Schlüssels (2 Byte, Big Endian) · verschlüsselter Schlüssel
 * (RSA-OAEP, SHA-256) · 12 Byte IV · 16 Byte Prüfsumme · Inhalt (ZIP, AES-256-GCM). Alles vor der Prüfsumme geht als
 * Zusatzdaten in sie ein.
 */
import { constants, createCipheriv, createDecipheriv, privateDecrypt, publicEncrypt, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { z } from "zod";

export const PUBLIC_KEY = new URL("../rohseiten.pub.pem", import.meta.url);

/** Eine Antwort, wie der Abruf sie bekam, vor jedem Kürzen */
export interface RawPage {
  /** Anbieter-ID */
  provider: string;
  /** Kennung der Seite (`unitIdOf`): bleibt über die Nächte gleich, auch wenn `{von}` und `{bis}` wandern */
  unit: string;
  /** Adresse der Anfrage */
  url: string;
  /** `html`, `browser`, `json-api`, `ical`, `pdf` (wie `artOf`) */
  art: string;
  status: number;
  /** Adresse nach allen Weiterleitungen; `programmeText` braucht sie als Basis der Links */
  finalUrl: string;
  /** dekodierter Text (gespeichert als UTF-8), PDF als Bytes */
  body: string | Uint8Array;
}

const EXTENSION: Readonly<Record<string, string>> = { "json-api": "json", ical: "ics", pdf: "pdf" };
/** Namen, die `packPages` vergibt; beim Entpacken ist jeder andere ein Fehler (kein Pfad aus dem Archiv gilt) */
const FILE_NAME = /^\d{4}-[a-z0-9-]+\.(?:html|json|ics|pdf)$/;

const RawIndex = z.strictObject({
  /** Ende des Abrufs (ISO mit Offset) */
  fetchedAt: z.iso.datetime({ offset: true, local: false }),
  pages: z.array(
    z.strictObject({
      file: z.string().regex(FILE_NAME),
      provider: z.string(),
      unit: z.string(),
      url: z.string(),
      art: z.string(),
      status: z.number().int(),
      finalUrl: z.string(),
    }),
  ),
});
type RawIndex = z.infer<typeof RawIndex>;

export function packPages(pages: readonly RawPage[], fetchedAt: string): Uint8Array {
  const files: Record<string, Uint8Array> = {};
  const index: RawIndex = { fetchedAt, pages: [] };
  // Feld für Feld: Die Antwort des Abrufs kennt mehr, und der strenge Index ließe sich damit nie wieder öffnen
  pages.forEach(({ provider, unit, url, art, status, finalUrl, body }, i) => {
    const slug = provider.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    const file = `${String(i + 1).padStart(4, "0")}-${slug}.${EXTENSION[art] ?? "html"}`;
    files[file] = typeof body === "string" ? strToU8(body) : body;
    index.pages.push({ file, provider, unit, url, art, status, finalUrl });
  });
  return zipSync({ "index.json": strToU8(JSON.stringify(index, null, 1)), ...files }, { level: 9 });
}

export function unpackPages(zip: Uint8Array): { index: RawIndex; files: ReadonlyMap<string, Uint8Array> } {
  const { "index.json": raw, ...rest } = unzipSync(zip);
  if (!raw) throw new Error("Archiv ohne index.json");
  const index = RawIndex.parse(JSON.parse(strFromU8(raw)));
  const known = new Set(index.pages.map((p) => p.file));
  for (const name of Object.keys(rest)) if (!known.has(name)) throw new Error(`unerwartete Datei im Archiv: ${name}`);
  for (const name of known) if (!(name in rest)) throw new Error(`Datei fehlt im Archiv: ${name}`);
  return { index, files: new Map(Object.entries(rest)) };
}

const MAGIC = Buffer.from("ZPR1");
const IV_BYTES = 12;
const TAG_BYTES = 16;
/** Nodes Standard für OAEP ist SHA-1, deshalb auf beiden Seiten ausdrücklich SHA-256 */
const oaep = (key: string) => ({ key, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" });

export function sealArchive(content: Uint8Array, publicPem: string): Uint8Array {
  const key = randomBytes(32);
  const iv = randomBytes(IV_BYTES);
  const wrapped = publicEncrypt(oaep(publicPem), key);
  const length = Buffer.alloc(2);
  length.writeUInt16BE(wrapped.length);
  const head = Buffer.concat([MAGIC, length, wrapped, iv]);
  const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(head);
  const body = Buffer.concat([cipher.update(content), cipher.final()]);
  return Buffer.concat([head, cipher.getAuthTag(), body]);
}

/** Wirft bei fremdem Format, falschem Schlüssel und jeder Veränderung der Datei. */
export function openArchive(sealed: Uint8Array, privatePem: string): Uint8Array {
  const data = Buffer.from(sealed.buffer, sealed.byteOffset, sealed.byteLength);
  const start = MAGIC.length + 2;
  if (data.length < start || !data.subarray(0, MAGIC.length).equals(MAGIC))
    throw new Error("keine Rohseiten-Datei (Kennung ZPR1 fehlt)");
  const headEnd = start + data.readUInt16BE(MAGIC.length) + IV_BYTES;
  if (data.length < headEnd + TAG_BYTES) throw new Error("Rohseiten-Datei abgeschnitten");
  const key = privateDecrypt(oaep(privatePem), data.subarray(start, headEnd - IV_BYTES));
  const iv = data.subarray(headEnd - IV_BYTES, headEnd);
  const decipher = createDecipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_BYTES });
  decipher.setAAD(data.subarray(0, headEnd));
  decipher.setAuthTag(data.subarray(headEnd, headEnd + TAG_BYTES));
  return Buffer.concat([decipher.update(data.subarray(headEnd + TAG_BYTES)), decipher.final()]);
}

/** Ergebnis im Bericht (`rawPages` in nightly.json) */
export type RawPagesResult = { pages: number; bytes: number } | { error: string };

/** Schreibt das verschlüsselte Archiv nach `file`. Wirft nie: Ein Fehler kostet das Archiv, nicht die Nacht (E3). */
export function saveRawPages(
  pages: readonly RawPage[],
  o: { file: string; fetchedAt: string; publicKey?: URL | string },
): RawPagesResult {
  try {
    const sealed = sealArchive(packPages(pages, o.fetchedAt), readFileSync(o.publicKey ?? PUBLIC_KEY, "utf8"));
    mkdirSync(dirname(o.file), { recursive: true });
    writeFileSync(o.file, sealed);
    return { pages: pages.length, bytes: sealed.byteLength };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

/** Entschlüsselt `file` und legt die Seiten samt `index.json` in den leeren Ordner `out`. Gibt ihre Zahl zurück. */
export function extractRawPages(o: { file: string; privateKey: string; out: string }): number {
  if (existsSync(o.out) && readdirSync(o.out).length > 0) throw new Error(`${o.out} ist nicht leer`);
  const { index, files } = unpackPages(openArchive(readFileSync(o.file), readFileSync(o.privateKey, "utf8")));
  mkdirSync(o.out, { recursive: true });
  for (const [name, content] of files) writeFileSync(join(o.out, name), content);
  writeFileSync(join(o.out, "index.json"), `${JSON.stringify(index, null, 1)}\n`);
  return index.pages.length;
}
