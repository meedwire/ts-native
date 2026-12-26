// Single-precision helpers built from plain language features: a Float32Array
// for rounding to f32 (the standard Math.fround polyfill) and a decimal printer
// that finds the shortest literal that parses back to the same f32.

const f32Scratch = new Float32Array(1);

export function f32round(x: number): number {
  f32Scratch[0] = x;
  return f32Scratch[0]!;
}

function zeros(n: number): string {
  let s = "";
  for (let i = 0; i < n; i++) s += "0";
  return s;
}

// Rounds a digit string to `keep` significant digits (half up). Returns the new
// digits and whether a carry made the number one digit longer.
function roundDigits(digits: string, keep: number): { digits: string; carry: boolean } {
  if (digits.length <= keep) return { digits, carry: false };
  const next = digits.charCodeAt(keep) - 48;
  const head: number[] = [];
  for (let i = 0; i < keep; i++) head.push(digits.charCodeAt(i) - 48);
  if (next >= 5) {
    let i = keep - 1;
    while (i >= 0) {
      if (head[i]! === 9) {
        head[i] = 0;
        i--;
      } else {
        head[i] = head[i]! + 1;
        break;
      }
    }
    if (i < 0) {
      head.unshift(1);
      head.pop();
      let out = "";
      for (let k = 0; k < head.length; k++) out += String(head[k]!);
      return { digits: out, carry: true };
    }
  }
  let out = "";
  for (let k = 0; k < head.length; k++) out += String(head[k]!);
  return { digits: out, carry: false };
}

function compose(digits: string, pointPos: number): string {
  // value = 0.DIGITS * 10^pointPos
  const exp10 = pointPos - 1;
  if (exp10 >= -5 && exp10 < 16) {
    if (pointPos <= 0) return "0." + zeros(-pointPos) + digits;
    if (digits.length <= pointPos) return digits + zeros(pointPos - digits.length) + ".0";
    return digits.slice(0, pointPos) + "." + digits.slice(pointPos);
  }
  const rest = digits.length > 1 ? digits.slice(1) : "0";
  return digits.charAt(0) + "." + rest + "e" + String(exp10);
}

// The digits and decimal point position of a positive finite number, from the
// shortest round-trip form of its f64 value.
function decompose(a: number): { digits: string; pointPos: number } {
  const text = String(a);
  let mantissa = text;
  let exp = 0;
  const e = text.indexOf("e");
  if (e >= 0) {
    mantissa = text.slice(0, e);
    exp = parseInt(text.slice(e + 1), 10);
  }
  const dot = mantissa.indexOf(".");
  let intPart = mantissa;
  let frac = "";
  if (dot >= 0) {
    intPart = mantissa.slice(0, dot);
    frac = mantissa.slice(dot + 1);
  }
  let digits = intPart + frac;
  let pointPos = intPart.length + exp;
  // strip leading zeros (adjusting the point) and trailing zeros
  let lead = 0;
  while (lead < digits.length - 1 && digits.charCodeAt(lead) === 48) lead++;
  digits = digits.slice(lead);
  pointPos -= lead;
  let end = digits.length;
  while (end > 1 && digits.charCodeAt(end - 1) === 48) end--;
  digits = digits.slice(0, end);
  return { digits, pointPos };
}

// A decimal literal for an f32 value that parses back to exactly that value.
// Negative values come back parenthesized; zero keeps its sign.
export function formatF32(value: number): string {
  const f = f32round(value);
  if (f === 0) return 1 / f < 0 ? "(-0.0)" : "0.0";
  const neg = f < 0;
  const a = neg ? -f : f;
  const d = decompose(a);
  let best = compose(d.digits, d.pointPos);
  for (let keep = 1; keep < d.digits.length; keep++) {
    const r = roundDigits(d.digits, keep);
    const pointPos = r.carry ? d.pointPos + 1 : d.pointPos;
    const parsed = parseFloat("0." + r.digits + "e" + String(pointPos));
    if (f32round(parsed) === a) {
      best = compose(r.digits, pointPos);
      break;
    }
  }
  return neg ? "(-" + best + ")" : best;
}
