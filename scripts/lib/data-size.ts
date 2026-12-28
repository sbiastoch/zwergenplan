/** Budgets der Datendateien je Netz (Plan 0078, E3): dieselben Grenzen wie für `vgn` in `.size-limit.json`. Rein. */

export interface SizeLimit {
  path: string;
  limit: string;
}

/** Grenze in Byte; ohne Eintrag ein Fehler, sonst fiele die Prüfung still weg */
export function limitOf(limits: readonly SizeLimit[], path: string): number {
  const limit = limits.find((l) => l.path === path)?.limit;
  const kb = /^([\d.]+) kB$/.exec(limit ?? "")?.[1];
  if (kb === undefined) throw new Error(`.size-limit.json: keine Grenze in kB für ${path}`);
  return Number(kb) * 1000;
}

export const overLimit = (path: string, bytes: number, limit: number): string[] =>
  bytes > limit ? [`${path}: ${Math.round(bytes / 1000)} kB gzip, erlaubt ${limit / 1000} kB`] : [];
