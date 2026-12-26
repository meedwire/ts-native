// `background-image: linear-gradient()/radial-gradient()` and `box-shadow` -> the text spec that
// `box-tree/looks.ts` turns into the numbers of the look table. Everything that needs
// the box size, the font size or the cascade color is resolved here; the reader only gets plain numbers
// and `#rrggbbaa` colors.
//
// Anything not understood returns "" (or an empty list): the declaration is dropped, as a browser does with
// a value it cannot parse, and the background color under it stays. Not supported (dropped): repeating and
// conic gradients, color-interpolation hints, `url()` layers. Several layers: the first one that is a
// supported gradient is painted, the others are a documented gap.
import { parseValue } from "@meedwire/ts-native-ui-css";

// Set by __ntui_web_deco_scan_number: the unit text after the number (lower case), or "".
let __ntui_web_deco_unit = "";

function __ntui_web_deco_is_space(code: number): boolean {
  return code === 32 || code === 9 || code === 10 || code === 13 || code === 12;
}

// Top-level split of `source` at commas (spaces = false) or at runs of whitespace (spaces = true), outside
// parentheses.
function __ntui_web_deco_split(source: string, spaces: boolean): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = -1;
  let index = 0;
  while (index < source.length) {
    const code = source.charCodeAt(index);
    if (code === 40) depth += 1;
    else if (code === 41 && depth > 0) depth -= 1;
    const isBreak = depth === 0 && (spaces ? __ntui_web_deco_is_space(code) : code === 44);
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

function __ntui_web_deco_scan_number(token: string): number {
  __ntui_web_deco_unit = "";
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
  __ntui_web_deco_unit = token.slice(index).toLowerCase();
  return sign * (whole + fraction);
}

// A length in px, with `percentBase` for `%` (NaN when `percentBase` is NaN and the token is a percentage).
function __ntui_web_deco_length(token: string, fontSize: number, percentBase: number): number {
  const amount = __ntui_web_deco_scan_number(token);
  if (Number.isNaN(amount)) return Number.NaN;
  const unit = __ntui_web_deco_unit;
  if (unit === "px") return amount;
  if (unit === "em") return amount * fontSize;
  if (unit === "rem") return amount * 16;
  if (unit === "%") return amount * percentBase * 0.01;
  if (unit === "" && amount === 0) return 0;
  return Number.NaN;
}

function __ntui_web_deco_is_percent(token: string): boolean {
  return token.length > 1 && token.charCodeAt(token.length - 1) === 37;
}

// An angle in degrees; NaN when the token is not an angle.
function __ntui_web_deco_angle(token: string): number {
  const amount = __ntui_web_deco_scan_number(token);
  if (Number.isNaN(amount)) return Number.NaN;
  const unit = __ntui_web_deco_unit;
  if (unit === "deg") return amount;
  if (unit === "turn") return amount * 360;
  if (unit === "grad") return amount * 0.9;
  if (unit === "rad") return (amount * 180) / Math.PI;
  if (unit === "" && amount === 0) return 0;
  return Number.NaN;
}

function __ntui_web_deco_fmt(value: number): string {
  const rounded = Math.round(value * 10000) / 10000;
  return rounded === 0 ? "0" : String(rounded);
}

function __ntui_web_deco_hex2(value: number): string {
  const clamped = value <= 0 ? 0 : value >= 255 ? 255 : Math.round(value);
  const digits = "0123456789abcdef";
  return digits.charAt(clamped >> 4) + digits.charAt(clamped & 15);
}

// `#rrggbbaa`, or "" when the token is not a color. `currentColor` is the element's resolved color text.
function __ntui_web_deco_color(token: string, currentColor: string): string {
  const parsed = parseValue("color", token);
  if (parsed.kind !== "color") return "";
  if (parsed.text === "currentcolor") {
    if (currentColor === token) return "";
    return __ntui_web_deco_color(currentColor, "");
  }
  return (
    "#" +
    __ntui_web_deco_hex2(parsed.r) +
    __ntui_web_deco_hex2(parsed.g) +
    __ntui_web_deco_hex2(parsed.b) +
    __ntui_web_deco_hex2(parsed.a * 255)
  );
}

function __ntui_web_deco_starts_with(text: string, prefix: string): boolean {
  return text.length >= prefix.length && text.slice(0, prefix.length).toLowerCase() === prefix;
}

// The inside of `name( ... )` when `layer` is exactly that call; "" otherwise (an empty call is no gradient).
function __ntui_web_deco_call_body(layer: string, name: string): string {
  if (!__ntui_web_deco_starts_with(layer, name + "(")) return "";
  if (layer.charCodeAt(layer.length - 1) !== 41) return "";
  return layer.slice(name.length + 1, layer.length - 1).trim();
}

// Color stops of the arguments `parts[first..]` against a gradient line of `lineLength` px (0: around a turn, by angles). Returns the
// `<n> (<pos> <#color>)...` text, or "" when a stop is not understood.
function __ntui_web_deco_stops(
  parts: string[],
  first: number,
  lineLength: number,
  currentColor: string,
  fontSize: number,
): string {
  const colors: string[] = [];
  const positions: number[] = [];
  const given: boolean[] = [];
  let index = first;
  while (index < parts.length) {
    const tokens = __ntui_web_deco_split(parts[index] ?? "", true);
    if (tokens.length < 1 || tokens.length > 3) return "";
    const color = __ntui_web_deco_color(tokens[0] ?? "", currentColor);
    if (color.length === 0) return "";
    let tokenIndex = 1;
    let count = 0;
    while (tokenIndex < tokens.length) {
      const token = tokens[tokenIndex] ?? "";
      let fraction = Number.NaN;
      if (__ntui_web_deco_is_percent(token)) {
        fraction = __ntui_web_deco_length(token, fontSize, 1);
      } else {
        fraction = lineLength > 0 ? __ntui_web_deco_length(token, fontSize, Number.NaN) / lineLength : __ntui_web_deco_angle(token) / 360;
      }
      if (Number.isNaN(fraction)) return "";
      colors.push(color);
      positions.push(fraction);
      given.push(true);
      count += 1;
      tokenIndex += 1;
    }
    if (count === 0) {
      colors.push(color);
      positions.push(0);
      given.push(false);
    }
    index += 1;
  }
  const total = colors.length;
  if (total < 2) return "";
  if (!(given[0] ?? false)) {
    positions[0] = 0;
    given[0] = true;
  }
  if (!(given[total - 1] ?? false)) {
    positions[total - 1] = 1;
    given[total - 1] = true;
  }
  // a stop never sits before the one that precedes it
  let highest = positions[0] ?? 0;
  let stop = 1;
  while (stop < total) {
    if (given[stop] ?? false) {
      const here = positions[stop] ?? 0;
      if (here < highest) positions[stop] = highest;
      else highest = here;
    }
    stop += 1;
  }
  // stops without a position share the gap between their neighbours evenly
  stop = 1;
  while (stop < total - 1) {
    if (!(given[stop] ?? false)) {
      let end = stop;
      while (end < total && !(given[end] ?? false)) end += 1;
      const before = positions[stop - 1] ?? 0;
      const after = positions[end] ?? 1;
      const step = (after - before) / (end - stop + 1);
      let fill = stop;
      while (fill < end) {
        positions[fill] = before + step * (fill - stop + 1);
        fill += 1;
      }
      stop = end;
    } else {
      stop += 1;
    }
  }
  let out = String(total);
  stop = 0;
  while (stop < total) {
    out += " " + __ntui_web_deco_fmt(positions[stop] ?? 0) + " " + (colors[stop] ?? "#00000000");
    stop += 1;
  }
  return out;
}

// Whether the first argument is already a color, with or without its positions.
function __ntui_web_deco_is_stop(lead: string, currentColor: string): boolean {
  return __ntui_web_deco_color(__ntui_web_deco_split(lead, true)[0] ?? "", currentColor).length > 0;
}

function __ntui_web_deco_radii_text(radii: number[]): string {
  return (
    __ntui_web_deco_fmt(radii[0] ?? 0) +
    " " +
    __ntui_web_deco_fmt(radii[1] ?? 0) +
    " " +
    __ntui_web_deco_fmt(radii[2] ?? 0) +
    " " +
    __ntui_web_deco_fmt(radii[3] ?? 0)
  );
}

function __ntui_web_deco_linear(
  body: string,
  width: number,
  height: number,
  radii: number[],
  currentColor: string,
  fontSize: number,
): string {
  const parts = __ntui_web_deco_split(body, false);
  let angle = 180;
  let first = 0;
  const lead = parts[0] ?? "";
  if (!__ntui_web_deco_is_stop(lead, currentColor)) {
    first = 1;
    const tokens = __ntui_web_deco_split(lead, true);
    if ((tokens[0] ?? "").toLowerCase() === "to") {
      let toTop = false;
      let toBottom = false;
      let toLeft = false;
      let toRight = false;
      let tokenIndex = 1;
      while (tokenIndex < tokens.length) {
        const side = (tokens[tokenIndex] ?? "").toLowerCase();
        if (side === "top") toTop = true;
        else if (side === "bottom") toBottom = true;
        else if (side === "left") toLeft = true;
        else if (side === "right") toRight = true;
        else return "";
        tokenIndex += 1;
      }
      if ((toTop && toBottom) || (toLeft && toRight) || tokens.length < 2 || tokens.length > 3) return "";
      if (!toTop && !toBottom && !toLeft && !toRight) return "";
      if (toTop && !toLeft && !toRight) angle = 0;
      else if (toBottom && !toLeft && !toRight) angle = 180;
      else if (toRight && !toTop && !toBottom) angle = 90;
      else if (toLeft && !toTop && !toBottom) angle = 270;
      else {
        // corner: the 50% line runs through the two other corners, so the angle follows the box shape
        const base = (Math.atan(height / width) * 180) / Math.PI;
        if (toTop && toRight) angle = base;
        else if (toBottom && toRight) angle = 180 - base;
        else if (toBottom && toLeft) angle = 180 + base;
        else angle = 360 - base;
      }
    } else {
      if (tokens.length !== 1) return "";
      angle = __ntui_web_deco_angle(tokens[0] ?? "");
      if (Number.isNaN(angle)) return "";
    }
  }
  const radians = (angle * Math.PI) / 180;
  const lineLength = Math.abs(width * Math.sin(radians)) + Math.abs(height * Math.cos(radians));
  const stops = __ntui_web_deco_stops(parts, first, lineLength, currentColor, fontSize);
  if (stops.length === 0) return "";
  return "lg " + __ntui_web_deco_fmt(angle) + " " + __ntui_web_deco_radii_text(radii) + " " + stops;
}

// One axis of a radial `at` position: a keyword (`left`/`center`/`right`, `top`/`center`/`bottom`) or a
// length/percentage. NaN when not understood.
function __ntui_web_deco_axis_position(token: string, horizontal: boolean, extent: number, fontSize: number): number {
  const word = token.toLowerCase();
  if (word === "center") return extent * 0.5;
  if (horizontal && word === "left") return 0;
  if (horizontal && word === "right") return extent;
  if (!horizontal && word === "top") return 0;
  if (!horizontal && word === "bottom") return extent;
  return __ntui_web_deco_length(token, fontSize, extent);
}

function __ntui_web_deco_is_vertical_word(token: string): boolean {
  const word = token.toLowerCase();
  return word === "top" || word === "bottom";
}

function __ntui_web_deco_is_horizontal_word(token: string): boolean {
  const word = token.toLowerCase();
  return word === "left" || word === "right";
}

// Where the words after `at` say, in px, or [] when they are not understood.
function __ntui_web_deco_center(position: string[], width: number, height: number, fontSize: number): number[] {
  if (position.length < 1 || position.length > 2) return [];
  const one = position[0] ?? "", two = position[1] ?? "center";
  // `top left` is `left top`: a vertical keyword first swaps the axes
  const swap = __ntui_web_deco_is_vertical_word(one) || __ntui_web_deco_is_horizontal_word(two);
  const x = __ntui_web_deco_axis_position(swap ? two : one, true, width, fontSize), y = __ntui_web_deco_axis_position(swap ? one : two, false, height, fontSize);
  return Number.isNaN(x) || Number.isNaN(y) ? [] : [x, y];
}

// Around a center: `cg <x> <y> <from, in turns> 0 <radii> <stops, in turns>`.
function __ntui_web_deco_conic(body: string, width: number, height: number, radii: number[], currentColor: string, fontSize: number): string {
  const parts = __ntui_web_deco_split(body, false), lead = parts[0] ?? "";
  let first = 0, from = 0, center = [width * 0.5, height * 0.5];
  if (!__ntui_web_deco_is_stop(lead, currentColor)) {
    let tokens = __ntui_web_deco_split(lead, true);
    first = 1;
    if ((tokens[0] ?? "").toLowerCase() === "from") {
      from = __ntui_web_deco_angle(tokens[1] ?? "") / 360;
      tokens = tokens.slice(2);
    }
    if (tokens.length > 0) center = (tokens[0] ?? "").toLowerCase() === "at" ? __ntui_web_deco_center(tokens.slice(1), width, height, fontSize) : [];
    if (Number.isNaN(from) || center.length === 0) return "";
  }
  const stops = __ntui_web_deco_stops(parts, first, 0, currentColor, fontSize);
  if (stops.length === 0) return "";
  return ["cg", __ntui_web_deco_fmt(center[0] ?? 0), __ntui_web_deco_fmt(center[1] ?? 0), __ntui_web_deco_fmt(from), "0", __ntui_web_deco_radii_text(radii), stops].join(" ");
}

function __ntui_web_deco_radial(
  body: string,
  width: number,
  height: number,
  radii: number[],
  currentColor: string,
  fontSize: number,
): string {
  const parts = __ntui_web_deco_split(body, false);
  let circle = false;
  let sizeKeyword = "farthest-corner";
  let radiusX = Number.NaN;
  let radiusY = Number.NaN;
  let centerX = width * 0.5;
  let centerY = height * 0.5;
  let first = 0;
  const lead = parts[0] ?? "";
  if (!__ntui_web_deco_is_stop(lead, currentColor)) {
    first = 1;
    const tokens = __ntui_web_deco_split(lead, true);
    let atIndex = tokens.length;
    let tokenIndex = 0;
    while (tokenIndex < tokens.length) {
      if ((tokens[tokenIndex] ?? "").toLowerCase() === "at") {
        atIndex = tokenIndex;
        break;
      }
      tokenIndex += 1;
    }
    const sizes: string[] = [];
    tokenIndex = 0;
    while (tokenIndex < atIndex) {
      const word = (tokens[tokenIndex] ?? "").toLowerCase();
      if (word === "circle") circle = true;
      else if (word === "ellipse") circle = false;
      else if (word === "closest-side" || word === "farthest-side" || word === "closest-corner" || word === "farthest-corner") sizeKeyword = word;
      else sizes.push(tokens[tokenIndex] ?? "");
      tokenIndex += 1;
    }
    if (sizes.length > 0) {
      sizeKeyword = "";
      if (circle) {
        if (sizes.length !== 1 || __ntui_web_deco_is_percent(sizes[0] ?? "")) return "";
        radiusX = __ntui_web_deco_length(sizes[0] ?? "", fontSize, Number.NaN);
        radiusY = radiusX;
      } else {
        if (sizes.length !== 2) return "";
        radiusX = __ntui_web_deco_length(sizes[0] ?? "", fontSize, width);
        radiusY = __ntui_web_deco_length(sizes[1] ?? "", fontSize, height);
      }
      if (Number.isNaN(radiusX) || Number.isNaN(radiusY) || radiusX <= 0 || radiusY <= 0) return "";
    }
    if (atIndex < tokens.length) {
      const center = __ntui_web_deco_center(tokens.slice(atIndex + 1), width, height, fontSize);
      if (center.length === 0) return "";
      centerX = center[0] ?? 0;
      centerY = center[1] ?? 0;
    }
  }
  if (sizeKeyword.length > 0) {
    const left = centerX;
    const right = width - centerX;
    const top = centerY;
    const bottom = height - centerY;
    const closestX = Math.min(Math.abs(left), Math.abs(right));
    const closestY = Math.min(Math.abs(top), Math.abs(bottom));
    const farthestX = Math.max(Math.abs(left), Math.abs(right));
    const farthestY = Math.max(Math.abs(top), Math.abs(bottom));
    if (sizeKeyword === "closest-side") {
      radiusX = circle ? Math.min(closestX, closestY) : closestX;
      radiusY = circle ? radiusX : closestY;
    } else if (sizeKeyword === "farthest-side") {
      radiusX = circle ? Math.max(farthestX, farthestY) : farthestX;
      radiusY = circle ? radiusX : farthestY;
    } else if (sizeKeyword === "closest-corner") {
      if (circle) {
        radiusX = Math.sqrt(closestX * closestX + closestY * closestY);
        radiusY = radiusX;
      } else {
        radiusX = closestX * Math.SQRT2;
        radiusY = closestY * Math.SQRT2;
      }
    } else {
      if (circle) {
        radiusX = Math.sqrt(farthestX * farthestX + farthestY * farthestY);
        radiusY = radiusX;
      } else {
        radiusX = farthestX * Math.SQRT2;
        radiusY = farthestY * Math.SQRT2;
      }
    }
    // a degenerate radius (center on the corner with a *-side size) paints nothing in a browser
    if (radiusX <= 0 || radiusY <= 0) return "";
  }
  const stops = __ntui_web_deco_stops(parts, first, radiusX, currentColor, fontSize);
  if (stops.length === 0) return "";
  return (
    "rg " +
    __ntui_web_deco_fmt(centerX) +
    " " +
    __ntui_web_deco_fmt(centerY) +
    " " +
    __ntui_web_deco_fmt(radiusX) +
    " " +
    __ntui_web_deco_fmt(radiusY) +
    " " +
    __ntui_web_deco_radii_text(radii) +
    " " +
    stops
  );
}

// Whether a gradient goes on past its last stop from the first one: the spec is the same.
export function ntuiWebGradientRepeats(layer: string): boolean {
  return __ntui_web_deco_starts_with(layer, "repeating-");
}

// The spec of the first supported gradient layer of a `background-image` value, or "" when there is none.
// `radii` are the box corner radii (top-left, top-right, bottom-right, bottom-left) in px.
export function ntuiWebBackgroundImageSpec(
  raw: string,
  width: number,
  height: number,
  radii: number[],
  currentColor: string,
  fontSize: number,
): string {
  if (width <= 0 || height <= 0) return "";
  const layers = __ntui_web_deco_split(raw, false);
  let index = 0;
  while (index < layers.length) {
    const said = layers[index] ?? "", layer = ntuiWebGradientRepeats(said) ? said.slice(10) : said;
    const linear = __ntui_web_deco_call_body(layer, "linear-gradient");
    if (linear.length > 0) {
      const spec = __ntui_web_deco_linear(linear, width, height, radii, currentColor, fontSize);
      if (spec.length > 0) return spec;
    }
    const radial = __ntui_web_deco_call_body(layer, "radial-gradient");
    if (radial.length > 0) {
      const spec = __ntui_web_deco_radial(radial, width, height, radii, currentColor, fontSize);
      if (spec.length > 0) return spec;
    }
    const conic = __ntui_web_deco_call_body(layer, "conic-gradient");
    if (conic.length > 0) {
      const spec = __ntui_web_deco_conic(conic, width, height, radii, currentColor, fontSize);
      if (spec.length > 0) return spec;
    }
    index += 1;
  }
  return "";
}

// One spec per shadow of a `box-shadow` value, in CSS order (the first shadow is the one painted on top).
// `outerRadii` are the border-box radii (outer shadows), `innerRadii` the padding-box radii (inset ones).
// A shadow that cannot be read drops the whole declaration: the result is empty.
export function ntuiWebBoxShadowSpecs(
  raw: string,
  currentColor: string,
  fontSize: number,
  outerRadii: number[],
  innerRadii: number[],
): string[] {
  const out: string[] = [];
  const text = raw.trim();
  if (text.length === 0 || text.toLowerCase() === "none") return out;
  const shadows = __ntui_web_deco_split(text, false);
  let index = 0;
  while (index < shadows.length) {
    const tokens = __ntui_web_deco_split(shadows[index] ?? "", true);
    let inset = false;
    let color = "";
    const lengths: number[] = [];
    let tokenIndex = 0;
    while (tokenIndex < tokens.length) {
      const token = tokens[tokenIndex] ?? "";
      if (token.toLowerCase() === "inset") {
        if (inset) return [];
        inset = true;
      } else {
        const length = __ntui_web_deco_length(token, fontSize, Number.NaN);
        if (!Number.isNaN(length)) {
          lengths.push(length);
        } else {
          const parsed = __ntui_web_deco_color(token, currentColor);
          if (parsed.length === 0 || color.length > 0) return [];
          color = parsed;
        }
      }
      tokenIndex += 1;
    }
    if (lengths.length < 2 || lengths.length > 4) return [];
    const blur = lengths.length > 2 ? (lengths[2] ?? 0) : 0;
    if (blur < 0) return [];
    if (color.length === 0) color = __ntui_web_deco_color(currentColor, "");
    if (color.length === 0) return [];
    out.push(
      "bs " +
        (inset ? "1" : "0") +
        " " +
        __ntui_web_deco_fmt(lengths[0] ?? 0) +
        " " +
        __ntui_web_deco_fmt(lengths[1] ?? 0) +
        " " +
        __ntui_web_deco_fmt(blur) +
        " " +
        __ntui_web_deco_fmt(lengths.length > 3 ? (lengths[3] ?? 0) : 0) +
        " " +
        color +
        " " +
        __ntui_web_deco_radii_text(inset ? innerRadii : outerRadii),
    );
    index += 1;
  }
  return out;
}
