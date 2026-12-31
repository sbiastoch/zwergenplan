/** Texte für GitHub in dessen Grenzen: Was darüber liegt, verwirft es ganz (Plan 0102, E5) */

/** Ein Issue fasst 65.536 Zeichen; der Rest ist für den Text um die Liste */
const ISSUE_LIST_CHARS = 60_000;
/** Je Schritt höchstens 1 MiB im Job-Summary */
const SUMMARY_BYTES = 1_000_000;

/** Liste fürs Issue; ist sie zu lang, endet sie mit der Zahl der übrigen Punkte. Unterpunkte sind eingerückt */
export function fitIssueList(lines: readonly string[]): string[] {
  let size = 0;
  const cut = lines.findIndex((l) => {
    size += l.length + 1;
    return size > ISSUE_LIST_CHARS;
  });
  if (cut < 0) return [...lines];
  const missing = lines.slice(cut).filter((l) => l.startsWith("- ")).length;
  return [...lines.slice(0, cut), ...(missing > 0 ? [`- und ${missing} weitere, siehe Commits`] : [])];
}

/** Bericht fürs Job-Summary, nur gekürzt, wenn GitHub ihn sonst verwürfe; ganz steht er im Artefakt */
export function fitSummary(md: string): string {
  if (Buffer.byteLength(md) <= SUMMARY_BYTES) return md;
  const head = Buffer.from(md).subarray(0, SUMMARY_BYTES).toString("utf8");
  return `${head.slice(0, head.lastIndexOf("\n"))}\n\nHier gekürzt, der ganze Bericht steht im Artefakt des Laufs.\n`;
}
