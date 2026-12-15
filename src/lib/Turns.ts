// The graph stores rational multiples of pi. Keep a typed fraction exact
// through splitting and fusion, even when a turn is not a whole number of degrees.
type Phase = [number, number];

export function parseTurns(input: string): Phase | undefined {
  const value = input.trim().replace("−", "-");
  if (!value) return [0, 1];
  const fraction = /^([+-]?\d+)\s*\/\s*(\d+)$/.exec(value);
  let numerator: number, denominator: number;
  if (fraction) {
    numerator = Number(fraction[1]);
    denominator = Number(fraction[2]);
  } else if (/^[+-]?(?:\d+\.?\d*|\.\d+)°?$/.test(value)) {
    const digits = value.replace("°", "");
    numerator = Number(digits.replace(".", ""));
    denominator = 10 ** (digits.split(".")[1]?.length ?? 0) * (value.endsWith("°") ? 360 : 1);
  } else return undefined;
  if (!denominator || !Number.isSafeInteger(2 * numerator) || !Number.isSafeInteger(2 * denominator)) return undefined;
  return [2 * (numerator % denominator), denominator];
}

export function turnsLabel(phase: Phase | undefined): string {
  if (!phase) return "0";
  const [p, q] = phase;
  return p % 2 === 0 ? `${p / 2}/${q}` : `${p}/${2 * q}`;
}
