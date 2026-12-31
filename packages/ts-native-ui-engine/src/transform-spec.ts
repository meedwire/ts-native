// CSS Transforms 1 (2D): `transform` and `transform-origin` -> the text spec "tf a b c d e f", and
// the same six numbers (`ntuiWebTransformValues`) that `box-tree/looks.ts` and `motion-values.ts` keep.
//
// The matrix is the CSS one (x' = a x + c y + e, y' = b x + d y + f) already folded with the transform origin
// and expressed in layout px RELATIVE TO THE TOP-LEFT CORNER OF THE BORDER BOX: p' = P + L(p - P), P the
// corner. Relative on purpose: scrolling or moving a box changes its x/y and the matrix
// must keep meaning the same thing, so nothing absolute may live in it.
//
// Everything that needs the box size (`%` in translate and in the origin) or the font size (`em`) is resolved
// here. A value the engine does not understand returns "": the declaration is dropped, as a browser does with
// a value it cannot parse, and the element is not transformed. 3D functions, `perspective()` and the
// individual `translate`/`rotate`/`scale` properties are not supported (dropped).


// Set by __ntui_web_tf_scan_number: the unit text after the number (lower case), or "".
let __ntui_web_tf_unit = "";

// The matrix of the last spec produced, as numbers (a, b, c, d, e, f: the same ones the spec carries, before
// the 4-decimal rounding of the text). The hit-test path reads it right after ntuiWebTransformSpec.
export const ntuiWebTransformValues: number[] = [1, 0, 0, 1, 0, 0];

// Fills the matrix result slots written by the helpers below.
let __ntui_web_tf_a = 1;
let __ntui_web_tf_b = 0;
let __ntui_web_tf_c = 0;
let __ntui_web_tf_d = 1;
let __ntui_web_tf_e = 0;
let __ntui_web_tf_f = 0;

function __ntui_web_tf_is_space(code: number): boolean {
  return code === 32 || code === 9 || code === 10 || code === 13 || code === 12;
}

function __ntui_web_tf_fmt(value: number): string {
  const rounded = Math.round(value * 10000) / 10000;
  return rounded === 0 ? "0" : String(rounded);
}

// Top-level split of `source` at commas (spaces = false) or at runs of whitespace (spaces = true), outside
// parentheses.
function __ntui_web_tf_split(source: string, spaces: boolean): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = -1;
  let index = 0;
  while (index < source.length) {
    const code = source.charCodeAt(index);
    if (code === 40) depth += 1;
    else if (code === 41 && depth > 0) depth -= 1;
    const isBreak = depth === 0 && (spaces ? __ntui_web_tf_is_space(code) : code === 44);
    if (isBreak) {
      if (start >= 0) out.push(source.slice(start, index).trim());
      start = -1;
    } else if (start < 0) {
      start = index;
    }
    index += 1;
  }
  if (start >= 0) out.push(source.slice(start).trim());
  return out;
}

function __ntui_web_tf_scan_number(token: string): number {
  __ntui_web_tf_unit = "";
  let index = 0;
  let sign = 1;
  if (index < token.length && (token.charCodeAt(index) === 45 || token.charCodeAt(index) === 43)) {
    if (token.charCodeAt(index) === 45) sign = -1;
    index += 1;
  }
  let whole = 0;
  let digits = 0;
  while (index < token.length) {
    const code = token.charCodeAt(index);
    if (code < 48 || code > 57) break;
    whole = whole * 10 + (code - 48);
    digits += 1;
    index += 1;
  }
  let fraction = 0;
  if (index < token.length && token.charCodeAt(index) === 46) {
    index += 1;
    let scale = 0.1;
    while (index < token.length) {
      const code = token.charCodeAt(index);
      if (code < 48 || code > 57) break;
      fraction = fraction + (code - 48) * scale;
      scale = scale * 0.1;
      digits += 1;
      index += 1;
    }
  }
  if (digits === 0) return Number.NaN;
  __ntui_web_tf_unit = token.slice(index).toLowerCase();
  return sign * (whole + fraction);
}

// A length in px (`%` against `percentBase`); NaN when it is not one. A bare 0 is a length.
function __ntui_web_tf_length(token: string, fontSize: number, percentBase: number): number {
  const amount = __ntui_web_tf_scan_number(token);
  if (Number.isNaN(amount)) return Number.NaN;
  const unit = __ntui_web_tf_unit;
  if (unit === "px") return amount;
  if (unit === "em") return amount * fontSize;
  if (unit === "rem") return amount * 16;
  if (unit === "%") return amount * percentBase * 0.01;
  if (unit === "" && amount === 0) return 0;
  return Number.NaN;
}

// A plain number (no unit); NaN otherwise.
function __ntui_web_tf_plain_number(token: string): number {
  const amount = __ntui_web_tf_scan_number(token);
  if (Number.isNaN(amount)) return Number.NaN;
  return __ntui_web_tf_unit === "" ? amount : Number.NaN;
}

// An angle in radians (deg, grad, rad, turn; a bare 0 is allowed); NaN otherwise.
function __ntui_web_tf_angle(token: string): number {
  const amount = __ntui_web_tf_scan_number(token);
  if (Number.isNaN(amount)) return Number.NaN;
  const unit = __ntui_web_tf_unit;
  if (unit === "deg") return (amount * Math.PI) / 180;
  if (unit === "grad") return (amount * Math.PI) / 200;
  if (unit === "rad") return amount;
  if (unit === "turn") return amount * 2 * Math.PI;
  if (unit === "" && amount === 0) return 0;
  return Number.NaN;
}

// result = result * (a b c d e f), the CSS composition (the function written last is applied first).
function __ntui_web_tf_multiply(a: number, b: number, c: number, d: number, e: number, f: number): void {
  // e e f usam a, b, c, d AINDA antigos: saem primeiro e vao direto ao destino (sem local, sem box a mais)
  __ntui_web_tf_e = __ntui_web_tf_a * e + __ntui_web_tf_c * f + __ntui_web_tf_e;
  __ntui_web_tf_f = __ntui_web_tf_b * e + __ntui_web_tf_d * f + __ntui_web_tf_f;
  const na = __ntui_web_tf_a * a + __ntui_web_tf_c * b;
  const nb = __ntui_web_tf_b * a + __ntui_web_tf_d * b;
  const nc = __ntui_web_tf_a * c + __ntui_web_tf_c * d;
  const nd = __ntui_web_tf_b * c + __ntui_web_tf_d * d;
  __ntui_web_tf_a = na;
  __ntui_web_tf_b = nb;
  __ntui_web_tf_c = nc;
  __ntui_web_tf_d = nd;
}

function __ntui_web_tf_is_finite(value: number): boolean {
  return value * 0 === 0;
}

// Applies one function (`name(arguments)`) to the running matrix. False when the function is unknown or its
// arguments are not valid.
function __ntui_web_tf_apply(name: string, args: string[], width: number, height: number, fontSize: number): boolean {
  const count = args.length;
  if (name === "translate" || name === "translatex" || name === "translatey") {
    if (name === "translate" ? count < 1 || count > 2 : count !== 1) return false;
    const first = __ntui_web_tf_length(args[0] as string, fontSize, name === "translatey" ? height : width);
    if (Number.isNaN(first)) return false;
    let second = 0;
    if (name === "translate" && count === 2) {
      second = __ntui_web_tf_length(args[1] as string, fontSize, height);
      if (Number.isNaN(second)) return false;
    }
    if (name === "translatex") __ntui_web_tf_multiply(1, 0, 0, 1, first, 0);
    else if (name === "translatey") __ntui_web_tf_multiply(1, 0, 0, 1, 0, first);
    else __ntui_web_tf_multiply(1, 0, 0, 1, first, second);
    return true;
  }
  // Flat: with a depth that is not zero it is not one.
  if (name === "translate3d") {
    if (count !== 3 || __ntui_web_tf_length(args[2] as string, fontSize, 0) !== 0) return false;
    return __ntui_web_tf_apply("translate", [args[0] as string, args[1] as string], width, height, fontSize);
  }
  if (name === "scale" || name === "scalex" || name === "scaley") {
    if (name === "scale" ? count < 1 || count > 2 : count !== 1) return false;
    const first = __ntui_web_tf_plain_number(args[0] as string);
    if (Number.isNaN(first)) return false;
    let second = first;
    if (name === "scale" && count === 2) {
      second = __ntui_web_tf_plain_number(args[1] as string);
      if (Number.isNaN(second)) return false;
    }
    if (name === "scalex") __ntui_web_tf_multiply(first, 0, 0, 1, 0, 0);
    else if (name === "scaley") __ntui_web_tf_multiply(1, 0, 0, first, 0, 0);
    else __ntui_web_tf_multiply(first, 0, 0, second, 0, 0);
    return true;
  }
  if (name === "rotate" || name === "rotatez") {
    if (count !== 1) return false;
    const angle = __ntui_web_tf_angle(args[0] as string);
    if (Number.isNaN(angle)) return false;
    const s = Math.sin(angle);
    const c = Math.cos(angle);
    __ntui_web_tf_multiply(c, s, -s, c, 0, 0);
    return true;
  }
  if (name === "skew" || name === "skewx" || name === "skewy") {
    if (name === "skew" ? count < 1 || count > 2 : count !== 1) return false;
    const first = __ntui_web_tf_angle(args[0] as string);
    if (Number.isNaN(first)) return false;
    let second = 0;
    if (name === "skew" && count === 2) {
      second = __ntui_web_tf_angle(args[1] as string);
      if (Number.isNaN(second)) return false;
    }
    const tanFirst = Math.sin(first) / Math.cos(first);
    const tanSecond = Math.sin(second) / Math.cos(second);
    if (!__ntui_web_tf_is_finite(tanFirst) || !__ntui_web_tf_is_finite(tanSecond)) return false;
    if (name === "skewx") __ntui_web_tf_multiply(1, 0, tanFirst, 1, 0, 0);
    else if (name === "skewy") __ntui_web_tf_multiply(1, tanFirst, 0, 1, 0, 0);
    else __ntui_web_tf_multiply(1, tanSecond, tanFirst, 1, 0, 0);
    return true;
  }
  if (name === "matrix") {
    if (count !== 6) return false;
    const a = __ntui_web_tf_plain_number(args[0] as string);
    const b = __ntui_web_tf_plain_number(args[1] as string);
    const c = __ntui_web_tf_plain_number(args[2] as string);
    const d = __ntui_web_tf_plain_number(args[3] as string);
    const e = __ntui_web_tf_plain_number(args[4] as string);
    const f = __ntui_web_tf_plain_number(args[5] as string);
    if (Number.isNaN(a) || Number.isNaN(b) || Number.isNaN(c) || Number.isNaN(d) || Number.isNaN(e) || Number.isNaN(f)) return false;
    __ntui_web_tf_multiply(a, b, c, d, e, f);
    return true;
  }
  return false;
}

// The lower case function name of `token` ("name(...)"), or "" when it is not shaped like that.
function __ntui_web_tf_function_name(token: string): string {
  const open = token.indexOf("(");
  if (open <= 0 || token.charCodeAt(token.length - 1) !== 41) return "";
  return token.slice(0, open).trim().toLowerCase();
}

// One coordinate of the origin: a keyword along `axis` (0 = x, 1 = y), a length or a percentage. NaN when it
// is none of them.
function __ntui_web_tf_origin_coordinate(token: string, axis: number, size: number, fontSize: number): number {
  const lower = token.toLowerCase();
  if (lower === "center") return size * 0.5;
  if (axis === 0 && lower === "left") return 0;
  if (axis === 0 && lower === "right") return size;
  if (axis === 1 && lower === "top") return 0;
  if (axis === 1 && lower === "bottom") return size;
  return __ntui_web_tf_length(token, fontSize, size);
}

function __ntui_web_tf_is_vertical_keyword(token: string): boolean {
  const lower = token.toLowerCase();
  return lower === "top" || lower === "bottom";
}

function __ntui_web_tf_is_horizontal_keyword(token: string): boolean {
  const lower = token.toLowerCase();
  return lower === "left" || lower === "right";
}

// Result slots of the origin (px from the border box's top-left corner).
let __ntui_web_tf_origin_x = 0;
let __ntui_web_tf_origin_y = 0;

// Reads `transform-origin` (initial `50% 50%`). An invalid value keeps the initial one.
function __ntui_web_tf_resolve_origin(origin: string, width: number, height: number, fontSize: number): void {
  __ntui_web_tf_origin_x = width * 0.5;
  __ntui_web_tf_origin_y = height * 0.5;
  const parts = __ntui_web_tf_split(origin.trim(), true);
  if (parts.length === 0 || parts.length > 3) return;
  const first = parts[0] as string;
  if (parts.length === 1) {
    if (__ntui_web_tf_is_vertical_keyword(first)) {
      const y = __ntui_web_tf_origin_coordinate(first, 1, height, fontSize);
      if (!Number.isNaN(y)) __ntui_web_tf_origin_y = y;
      return;
    }
    const x = __ntui_web_tf_origin_coordinate(first, 0, width, fontSize);
    if (!Number.isNaN(x)) __ntui_web_tf_origin_x = x;
    return;
  }
  const second = parts[1] as string;
  // `top left` is `left top`: a vertical keyword first or a horizontal keyword second swaps the pair.
  const swap = __ntui_web_tf_is_vertical_keyword(first) || __ntui_web_tf_is_horizontal_keyword(second);
  const xToken = swap ? second : first;
  const yToken = swap ? first : second;
  if (__ntui_web_tf_is_horizontal_keyword(yToken) || __ntui_web_tf_is_vertical_keyword(xToken)) return;
  if (parts.length === 3 && Number.isNaN(__ntui_web_tf_length(parts[2] as string, fontSize, 0))) return;
  const x = __ntui_web_tf_origin_coordinate(xToken, 0, width, fontSize);
  const y = __ntui_web_tf_origin_coordinate(yToken, 1, height, fontSize);
  if (Number.isNaN(x) || Number.isNaN(y)) return;
  __ntui_web_tf_origin_x = x;
  __ntui_web_tf_origin_y = y;
}

// Where the origin is, in `ntuiWebTransformValues` 4 and 5.
export function ntuiWebTransformOrigin(origin: string, width: number, height: number, fontSize: number): void {
  __ntui_web_tf_resolve_origin(origin, width, height, fontSize);
  ntuiWebTransformValues[4] = __ntui_web_tf_origin_x;
  ntuiWebTransformValues[5] = __ntui_web_tf_origin_y;
}
// A length in px, with percentages of `base`; NaN when it is not one.
export function ntuiWebTransformLength(text: string, base: number, fontSize: number): number { return __ntui_web_tf_length(text.trim(), fontSize, base); }

// `transform` + `transform-origin` of one border box (`width` x `height` layout px) -> "tf a b c d e f", or ""
// when the element is not transformed: `none`, empty, or a value that is not understood.
export function ntuiWebTransformSpec(transform: string, origin: string, width: number, height: number, fontSize: number): string {
  const source = transform.trim();
  if (source.length === 0 || source.toLowerCase() === "none") return "";
  __ntui_web_tf_a = 1;
  __ntui_web_tf_b = 0;
  __ntui_web_tf_c = 0;
  __ntui_web_tf_d = 1;
  __ntui_web_tf_e = 0;
  __ntui_web_tf_f = 0;
  const calls = __ntui_web_tf_split(source, true);
  let index = 0;
  while (index < calls.length) {
    const call = calls[index] as string;
    const name = __ntui_web_tf_function_name(call);
    if (name.length === 0) return "";
    const inner = call.slice(call.indexOf("(") + 1, call.length - 1);
    const args = __ntui_web_tf_split(inner, false);
    if (!__ntui_web_tf_apply(name, args, width, height, fontSize)) return "";
    index += 1;
  }
  __ntui_web_tf_resolve_origin(origin, width, height, fontSize);
  const ox = __ntui_web_tf_origin_x;
  const oy = __ntui_web_tf_origin_y;
  // p' = A (p - O) + O + t
  const e = ox - (__ntui_web_tf_a * ox + __ntui_web_tf_c * oy) + __ntui_web_tf_e;
  const f = oy - (__ntui_web_tf_b * ox + __ntui_web_tf_d * oy) + __ntui_web_tf_f;
  if (!__ntui_web_tf_is_finite(e) || !__ntui_web_tf_is_finite(f) || !__ntui_web_tf_is_finite(__ntui_web_tf_a + __ntui_web_tf_b + __ntui_web_tf_c + __ntui_web_tf_d)) return "";
  ntuiWebTransformValues[0] = __ntui_web_tf_a;
  ntuiWebTransformValues[1] = __ntui_web_tf_b;
  ntuiWebTransformValues[2] = __ntui_web_tf_c;
  ntuiWebTransformValues[3] = __ntui_web_tf_d;
  ntuiWebTransformValues[4] = e;
  ntuiWebTransformValues[5] = f;
  return (
    "tf " +
    __ntui_web_tf_fmt(__ntui_web_tf_a) + " " +
    __ntui_web_tf_fmt(__ntui_web_tf_b) + " " +
    __ntui_web_tf_fmt(__ntui_web_tf_c) + " " +
    __ntui_web_tf_fmt(__ntui_web_tf_d) + " " +
    __ntui_web_tf_fmt(e) + " " +
    __ntui_web_tf_fmt(f)
  );
}
