import "native:string";
import { splitSpaceTopLevel } from "../utils/split";
import { lower, trim } from "../utils/string";

// A `clip-path` that cuts by a box with round corners: how far it is from the four sides and its four radii, or of a circle its radius and where
// it is. Undefined: `none`, or a shape that is not read (`ellipse()`, `polygon()`, `path()`, `url()`, corners that are not of a circle).
export function parseClipPath(raw: string): string[] | undefined {
  const text = lower(trim(raw)), open = text.indexOf("("), circle = text.startsWith("circle("), close = text.lastIndexOf(")"), box = trim(text.slice(close + 1));
  if ((!circle && !text.startsWith("inset(")) || close < open || (box !== "" && box !== "border-box")) return undefined;
  const words = splitSpaceTopLevel(trim(text.slice(open + 1, close))), at = words.indexOf(circle ? "at" : "round"), first = at < 0 ? words : words.slice(0, at), rest = at < 0 ? [] : words.slice(at + 1);
  if (at >= 0 && rest.length === 0) return undefined;
  if (circle) {
    const radius = first[0] ?? "closest-side";
    return first.length < 2 && (radius.endsWith("st-side") || isLength(radius)) ? [radius, at < 0 ? "center" : rest.join(" ")] : undefined;
  }
  if (first.length === 0 || first.length > 4 || rest.length > 4 || !first.every(isLength) || !rest.every((word) => isLength(word) && !word.includes("%") && !word.startsWith("-"))) return undefined;
  return [...fourOf(first), ...fourOf(rest)];
}
function isLength(word: string): boolean {
  const code = word.charCodeAt(0);
  return code < 58 && code !== 47 && code > 42 || word.endsWith(")");
}
// One to four values, as in `margin`.
function fourOf(words: string[]): string[] {
  const top = words[0] ?? "0", right = words[1] ?? top;
  return [top, right, words[2] ?? top, words[3] ?? right];
}
