// What a stylesheet of an app says that the engine would take and do nothing with: the compiler refuses it, with the line and what to write
// instead. Runs in Bun when the app is compiled, with the cascade of the engine; nothing of it goes into the program.
import { supportsConditionHolds } from "@meedwire/ts-native-ui-css";
import { declarationEntries } from "@meedwire/ts-native-ui-engine/box-tree/cascade";

// RULE: the selectors it is under.
export interface Unsupported { line: number; text: string; why: string; rule: string }

const ALIGN = "normal stretch flex-start start self-start left center flex-end end self-end right baseline first\u00a0baseline auto space-between space-around space-evenly";
const BORDER = "none hidden solid dashed dotted double groove ridge inset outset";
// The words the style step of the engine tells apart, by property. Any other one falls back to some default there, in silence.
const WORDS: Record<string, string> = {
  "display": "none block inline inline-block flex inline-flex grid inline-grid flow-root list-item -webkit-box -webkit-inline-box table inline-table table-header-group table-row-group table-footer-group table-row table-cell",
  "list-style-type": "none disc circle square decimal decimal-leading-zero lower-alpha upper-alpha lower-latin upper-latin lower-roman upper-roman",
  "list-style-position": "inside outside",
  "position": "static relative absolute fixed sticky",
  "box-sizing": "content-box border-box",
  "visibility": "visible hidden collapse",
  "pointer-events": "auto none all",
  "overflow-x": "visible hidden clip scroll auto",
  "overflow-y": "visible hidden clip scroll auto",
  "white-space": "normal nowrap pre pre-wrap pre-line break-spaces",
  "overflow-wrap": "normal break-word anywhere",
  "word-break": "normal break-all break-word",
  "text-align": "left right center justify start end",
  "text-align-last": "auto left right center justify start end",
  "text-transform": "none uppercase lowercase capitalize",
  "font-style": "normal italic oblique",
  "text-overflow": "clip ellipsis",
  "field-sizing": "fixed content",
  "flex-direction": "row row-reverse column column-reverse",
  "flex-wrap": "nowrap wrap wrap-reverse",
  "justify-content": ALIGN, "justify-items": ALIGN, "justify-self": ALIGN, "align-content": ALIGN, "align-items": ALIGN, "align-self": ALIGN,
  "vertical-align": "baseline sub super text-top text-bottom middle top bottom",
  "border-top-style": BORDER, "border-right-style": BORDER, "border-bottom-style": BORDER, "border-left-style": BORDER,
  "outline-style": "none hidden auto solid dashed dotted",
  "text-decoration-line": "none underline overline line-through",
  "text-decoration-style": "solid double dotted dashed wavy",
  "scrollbar-width": "auto thin none",
  "object-fit": "fill contain cover none scale-down",
  "appearance": "none auto textfield",
  "grid-auto-flow": "row column dense",
  "animation-play-state": "running",
  "border-collapse": "separate collapse", "table-layout": "auto fixed", "caption-side": "top bottom", "empty-cells": "show",
  "overscroll-behavior-x": "auto contain none", "overscroll-behavior-y": "auto contain none",
};

// Properties the engine does not read, with the values that say what it does anyway.
const ALREADY: Record<string, string> = {
  "list-style-image": "none",
  "word-spacing": "normal 0 0px",
  "background-attachment": "scroll",
  "float": "none",
  "clear": "none",
  "resize": "none",
  "direction": "ltr",
  "writing-mode": "horizontal-tb",
  "user-select": "none",
  "-webkit-user-select": "none",
  "-webkit-font-smoothing": "antialiased auto",
  "-webkit-tap-highlight-color": "transparent",
  "-webkit-text-size-adjust": "none 100%",
  "text-size-adjust": "none 100%",
  "-webkit-box-orient": "horizontal inline-axis",
  "scroll-behavior": "auto",
  "text-rendering": "auto optimizelegibility geometricprecision",
  // Chrome does not read it either.
  "speak": "none never normal auto",
};

const INSTEAD: [RegExp, string][] = [
  [/^word-spacing$/, "space the words with `margin` or `gap`, each in an element of its own"],
  [/^(float|clear|shape-)/, "lay the boxes out with `display: flex` or `grid`"],
  [/^column(s$|-(?!gap))/, "lay the columns out with `display: grid` and `grid-template-columns`"],
  [/^(direction|writing-mode|unicode-bidi|text-orientation)$/, "text is written from left to right, in horizontal lines"],
  [/^(-webkit-)?mask/, "cut the box with `clip-path` or `border-radius`"],
  [/^cursor$/, "the pointer does not change over an element yet"],
  [/^will-change$/, "the engine makes its layers by itself"],
];
const WIDE = "initial inherit unset revert revert-layer".split(" ");
const NO_ELLIPSE = "corners are circular: write one radius per corner, without `/`";
const NO_ATTACHMENT = "the background moves with its box: put it on an element with `position: fixed` behind what scrolls";

// The words of a value at its top level, and the parts between its commas: what is inside parentheses or quotes is one piece.
function split(value: string, at: RegExp): string[] {
  const parts: string[] = [];
  let part = "", depth = 0, quote = "";
  for (const c of value) {
    if (quote !== "") { if (c === quote) quote = ""; }
    else if (c === "\"" || c === "'") quote = c;
    else if (c === "(") depth += 1;
    else if (c === ")") depth -= 1;
    else if (depth === 0 && at.test(c)) { parts.push(part); part = ""; continue; }
    part += c;
  }
  parts.push(part);
  return parts.map((one) => one.trim()).filter((one) => one !== "");
}
const SPACE = /\s/, COMMA = /,/, SLASH = /\//;

let columns: Map<number, [string, string[]]> | undefined;
// The table of words by the number the cascade gives each property.
function wordsByColumn(): Map<number, [string, string[]]> {
  if (columns !== undefined) return columns;
  columns = new Map();
  for (const [name, words] of Object.entries(WORDS)) {
    const id = declarationEntries(`${name}: ${words.split(" ")[0]}`)[0]?.id;
    if (id === undefined) throw new Error(`check-css: the engine does not read ${name}`);
    columns.set(id, [name, words.split(" ").map((word) => word.replace("\u00a0", " "))]);
  }
  return columns;
}

function unread(name: string): string {
  if (name.startsWith("-webkit-") && reads(name.slice(8))) return `the engine does not read the prefix: write \`${name.slice(8)}\``;
  return `the engine does not read \`${name}\`: ${INSTEAD.find(([names]) => names.test(name))?.[1] ?? "remove it"}`;
}

// Whether the engine reads a property at all, for a value of it that says nothing.
function reads(name: string): boolean { return ["initial", "1"].some((value) => declarationEntries(`${name}: ${value}`).length > 0); }

// Why one declaration does nothing, or undefined when it does what it says. `clamps`: the sheet limits the lines of some box.
function whyNot(name: string, value: string, beside: Set<string>, clamps: boolean): string | undefined {
  const word = value.toLowerCase();
  // What other browsers read, Chrome does not either. Beside the property itself, its old `-webkit-` name adds nothing.
  if (WIDE.includes(word) || /^-(moz|ms|o)-/.test(name) || (name.startsWith("-webkit-") && beside.has(name.slice(8)))) return undefined;
  if (name === "display" && word === "contents") return "every element has a box: write `<>…</>` in place of the element";
  if (name === "background-attachment") return split(word, COMMA).every((one) => one === "scroll") ? undefined : NO_ATTACHMENT;
  if (name === "background" && split(word, /[\s,]/).some((one) => one === "fixed" || one === "local")) return NO_ATTACHMENT;
  if (name.endsWith("-radius") && (split(word, SLASH).length > 1 || (name !== "border-radius" && split(word, SPACE).length > 1))) return NO_ELLIPSE;
  if ((name === "animation" || name === "animation-name") && split(word, COMMA).length > 1) return "one animation per element: join them in one `@keyframes`, or wrap the element";
  // The old way to cut a text after some lines says it too; without the limit of lines a `-webkit-box` is a row here.
  if (name === "-webkit-box-orient" && word === "vertical") return clamps ? undefined : "write `display: flex; flex-direction: column`";
  if (name === "text-wrap" || name === "text-wrap-style") if (word === "balance" || word === "pretty") return "lines are not balanced: break them with `max-width` or `<br />`";
  if ((name === "font-variant" || name === "font-variant-numeric") && !["normal", "none", "tabular-nums"].includes(word)) return "of `font-variant` only `tabular-nums` is read";
  if (/^(-webkit-)?font-feature-settings$/.test(name)) return /^(normal|(["'])liga\2(\s+(0|1|on|off))?)$/.test(word) ? undefined : "of `font-feature-settings` only `\"liga\"` is read";
  if (name === "font-variant-ligatures" && !["normal", "none", "common-ligatures", "no-common-ligatures", "no-discretionary-ligatures", "no-historical-ligatures"].includes(word)) return "only the common ligatures are read, of the fonts of icons";
  if (name === "font" && split(word, SPACE).includes("small-caps")) return "there are no small capitals: write them with `text-transform: uppercase` and a smaller `font-size`";
  if (ALREADY[name]?.split(" ").includes(word) === true) return undefined;
  // What `var()` gives is only known with the app running: only the name is checked.
  if (word.includes("var(")) return reads(name) ? undefined : unread(name);
  if (/(^|\s)(safe|unsafe|last)\s/.test(word) && /^(justify|align|place)-/.test(name)) return "`safe`, `unsafe` and `last baseline` are not read: write the alignment alone";
  const entries = declarationEntries(`${name}: ${value}`);
  if (entries.length === 0) return !reads(name) ? unread(name) : word === "none" || word === "normal" || word === "auto" ? undefined : "the engine does not read this value";
  for (const entry of entries) {
    const column = wordsByColumn().get(entry.id);
    if (column === undefined) continue;
    const said = entry.value, items = said.kind === "list" ? said.items : [said];
    for (const item of items) {
      if (item.kind !== "keyword" && item.kind !== "string") continue;
      // Some come as one text with all of them: `row dense`, `running, running`, `first baseline`.
      const whole = item.value.toLowerCase(), [property, words] = column;
      if (words.includes(whole) || WIDE.includes(whole) || whole.startsWith("var(")) continue;
      const each = split(whole, /[\s,]/);
      if (each.length < 2 || !each.every((one) => words.includes(one))) return `of \`${property}\` the engine reads: ${words.join(", ")}`;
    }
  }
  return undefined;
}

// The stylesheet with its comments blanked, and a copy where what is inside quotes and parentheses cannot be taken for structure.
function masked(css: string): { clean: string; mask: string } {
  let clean = "", mask = "", quote = "", depth = 0;
  for (let i = 0; i < css.length; i++) {
    const c = css[i]!;
    if (quote !== "") {
      if (c === "\\") { const two = css.slice(i, i + 2); clean += two; mask += "x".repeat(two.length); i += 1; continue; }
      clean += c; mask += c === quote ? c : "x";
      if (c === quote) quote = "";
      continue;
    }
    if (c === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2), stop = end < 0 ? css.length : end + 2, blank = css.slice(i, stop).replace(/[^\n]/g, " ");
      clean += blank; mask += blank; i = stop - 1;
      continue;
    }
    if (c === "\"" || c === "'") quote = c;
    else if (c === "(") depth += 1;
    else if (c === ")") depth -= 1;
    clean += c; mask += depth > 0 && "{};".includes(c) ? "x" : c;
  }
  return { clean, mask };
}

export function unsupportedCss(css: string): Unsupported[] {
  const found: Unsupported[] = [], { clean, mask } = masked(css);
  const clamps = /(^|[;{\s])(-webkit-)?line-clamp\s*:/.test(mask);
  const lineOf = (at: number): number => clean.slice(0, at).split("\n").length;
  let rule = "";
  const refuse = (at: number, text: string, why: string): void => { found.push({ line: lineOf(at), text, why, rule }); };

  // The statements and blocks between `from` and `to`.
  const walk = (from: number, to: number): void => {
    const declared: { at: number; name: string; value: string; text: string }[] = [];
    let start = from;
    for (let i = from; i <= to; i++) {
      const c = i === to ? ";" : mask[i];
      if (c !== ";" && c !== "{") continue;
      const text = clean.slice(start, i).trim(), at = start + clean.slice(start, i).search(/\S|$/);
      if (c === "{") {
        let depth = 1, end = i + 1;
        for (; end < to; end++) {
          if (mask[end] === "{") depth += 1;
          else if (mask[end] === "}" && --depth === 0) break;
        }
        block(at, text, i + 1, end);
        i = end;
      } else if (text.startsWith("@")) {
        if (/^@import\b/i.test(text)) refuse(at, "@import", "import the file from the code instead: `import \"./file.css\"`");
      } else {
        const colon = text.indexOf(":"), name = text.slice(0, colon).trim().toLowerCase();
        if (colon > 0 && !name.startsWith("--")) declared.push({ at, name, value: text.slice(colon + 1).replace(/\s*!\s*important\s*$/i, "").trim(), text: text.replace(/\s+/g, " ") });
      }
      start = i + 1;
    }
    const beside = new Set(declared.map((one) => one.name));
    for (const { at, name, value, text } of declared) {
      const why = whyNot(name, value, beside, clamps);
      if (why !== undefined) refuse(at, text, why);
    }
  };
  const block = (at: number, prelude: string, from: number, to: number): void => {
    const about = /^@([-\w]+)\s*([\s\S]*)$/.exec(prelude);
    if (about === null) { const outer = rule; rule = prelude; walk(from, to); rule = outer; return; }
    const name = about[1]!.toLowerCase();
    if (name === "font-face") return;
    if (name === "supports" && !supportsConditionHolds(about[2]!)) return;
    if (name === "media" || name === "supports" || name === "layer" || name === "keyframes" || name === "-webkit-keyframes") { walk(from, to); return; }
    refuse(at, `@${name}`, name === "container" ? "there are no container queries: use `@media`, or give the element a class from the code" : "the whole block would be left out: remove it");
  };
  walk(0, clean.length);
  return found.sort((a, b) => a.line - b.line);
}
