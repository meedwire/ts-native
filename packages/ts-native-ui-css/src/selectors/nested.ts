import "native:string";
import { splitTopLevel } from "../utils/split";
import { trim } from "../utils/string";

function isSimple(selector: string): boolean {
  const first = selector.charAt(0);
  if (first !== "." && first !== "#" && first !== ":" && first !== "[") return false;
  for (let i = 1; i < selector.length; i++) { const c = selector.charAt(i); if (c === " " || c === ">" || c === "+" || c === "~" || c === "\n" || c === "\t") return false; }
  return true;
}
// CSS Nesting 1 §3: o seletor de um bloco dentro de outro, escrito como se estivesse fora. "" = a lista tem uma entrada vazia.
export function nestedSelector(parent: string, inner: string): string {
  const out: string[] = [], whole = parent.indexOf(",") >= 0 ? ":is(" + parent + ")" : parent;
  // So um nome composto por classes, ids ou estados pode ir no meio de outro seletor como esta.
  const simple = whole === parent && isSimple(parent);
  for (const entry of splitTopLevel(inner, 44)) {
    const text = trim(entry);
    if (text.length === 0) return "";
    if (text.indexOf("&") < 0) { out.push(whole + " " + text); continue; }
    let built = "";
    for (let i = 0; i < text.length; i++) {
      if (text.charAt(i) !== "&") { built += text.charAt(i); continue; }
      built += simple || i === 0 ? whole : ":is(" + parent + ")";
    }
    out.push(built);
  }
  return out.join(", ");
}
