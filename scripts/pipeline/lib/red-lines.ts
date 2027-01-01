/**
 * Was ein rotes Gate für den Bericht nennt: die Zeilen, die das Scheitern melden (`check:fast`, Vitest), höchstens drei.
 * Vitest endet mit Hinweisen zur Laufzeit, deshalb genügt das Ende nur, wenn keine Zeile so beginnt
 */
export function redLines(output: string): string[] {
  const lines = output.split("\n").flatMap((l) => l.trim() || []);
  const red = [...new Set(lines.filter((l) => /^(✗|FAIL )/.test(l)))];
  return red.length > 0 ? red.slice(0, 3) : lines.slice(-3);
}
