import { __ntsc_json_object_keys_api, __ntsc_json_plain_get_property_api } from "native:ts";

type InlineProperty =
  | "width" | "height" | "minWidth" | "maxWidth" | "minHeight" | "maxHeight"
  | "background" | "backgroundColor" | "color" | "opacity" | "overflow"
  | "position" | "top" | "left" | "right" | "bottom" | "zIndex" | "aspectRatio"
  | "flex" | "flexDirection" | "flexGrow" | "flexShrink" | "flexBasis" | "flexWrap"
  | "alignItems" | "alignSelf" | "alignContent" | "justifyContent" | "gap" | "rowGap" | "columnGap"
  | "fontFamily" | "fontSize" | "fontWeight" | "fontStyle" | "lineHeight" | "textAlign" | "letterSpacing"
  | "border" | "borderWidth" | "borderColor" | "borderStyle" | "borderRadius" | "boxSizing"
  | "transition" | "transform" | "boxShadow" | "order"
  | "verticalAlign" | "borderCollapse" | "borderSpacing" | "captionSide" | "tableLayout"
  | `${"margin" | "padding"}${"" | "Top" | "Bottom" | "Left" | "Right" | "Horizontal" | "Vertical"}`;

// The values of `display` the engine tells apart. A stylesheet with another one stops the build (ts-native-ui-app); here it is the type, and
// its name is what the error says.
type ElementDisplayUseAFragmentForContents =
  | "none" | "block" | "inline" | "inline-block" | "flex" | "inline-flex" | "grid" | "inline-grid" | "flow-root" | "-webkit-box" | "-webkit-inline-box"
  | "table" | "inline-table" | "table-header-group" | "table-row-group" | "table-footer-group" | "table-row" | "table-cell" | "table-caption" | "table-column-group" | "table-column"
  | "inherit" | "initial" | "unset" | "revert";

export type InlineStyle = {
  [K in InlineProperty]?: string | number;
} & {
  display?: ElementDisplayUseAFragmentForContents;
} & {
  [K in ":hover" | ":active" | `@media ${string}`]?: InlineStyle;
};

function inlineIdentifier(text: string): boolean {
  if (text.length === 0) return false;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code >= 65 && code <= 90) continue;
    if (code >= 97 && code <= 122) continue;
    if (code === 95 || code === 45) continue;
    if (i > 0 && code >= 48 && code <= 57) continue;
    return false;
  }
  return true;
}

function inlineProperty(key: string): string {
  if (inlineIdentifier(key) === false || key.startsWith("-")) return "";
  let name = "";
  for (let i = 0; i < key.length; i++) {
    const code = key.charCodeAt(i);
    const letter = key.charAt(i);
    if (code >= 65 && code <= 90) name += "-" + letter.toLowerCase();
    else name += letter;
  }
  return name;
}

// Aceita valores e funções do CSS (cores, transform, calc, curvas): parênteses fechados e nada que saia da declaração. Sem escapes, comentários nem url().
function inlineSafeValue(value: string): boolean {
  if (value.length === 0 || value.toLowerCase().includes("url(")) return false;
  let depth = 0;
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code >= 48 && code <= 57) continue;
    if (code >= 65 && code <= 90) continue;
    if (code >= 97 && code <= 122) continue;
    if (code === 40) depth += 1;
    else if (code === 41) depth -= 1;
    else if (!" #%,.+-_/*".includes(value.charAt(i))) return false;
    if (depth < 0) return false;
  }
  return depth === 0 && !value.includes("/*");
}

function inlineMedia(key: string): boolean {
  if (!key.startsWith("@media ") || key.length <= 7) return false;
  let depth = 0;
  for (let i = 7; i < key.length; i++) {
    const c = key.charAt(i);
    if (c === "(") depth += 1;
    else if (c === ")") depth -= 1;
    else if (!" abcdefghijklmnopqrstuvwxyz0123456789-:.,%".includes(c)) return false;
    if (depth < 0) return false;
  }
  return depth === 0;
}

function inlineUnitless(name: string): boolean {
  return name === "opacity" || name === "flex" || name === "flex-grow" ||
    name === "flex-shrink" || name === "font-weight" || name === "z-index" ||
    name === "order" || name === "aspect-ratio" || name === "line-height" || name === "scale" ||
    name === "line-clamp" || name === "-webkit-line-clamp" || name === "column-count";
}

function inlineDeclaration(key: string, value: string | number): string {
  const name = inlineProperty(key);
  if (name === "") return "";
  let css = "";
  if (typeof value === "number") {
    if (Number.isFinite(value) === false) return "";
    css = String(value);
    if (inlineUnitless(name) === false) css += "px";
  } else {
    css = value.trim();
    if (inlineSafeValue(css) === false) return "";
  }
  const suffix = ":" + css + ";";
  if (name === "padding-horizontal" || name === "margin-horizontal") {
    const base = name.slice(0, name.indexOf("-"));
    return base + "-left" + suffix + base + "-right" + suffix;
  }
  if (name === "padding-vertical" || name === "margin-vertical") {
    const base = name.slice(0, name.indexOf("-"));
    return base + "-top" + suffix + base + "-bottom" + suffix;
  }
  return name + suffix;
}

function inlineRules(style: InlineStyle, selector: string): string {
  let declarations = "";
  let variants = "";
  const keys = __ntsc_json_object_keys_api(style);
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i];
    if (key === undefined) continue;
    const value = __ntsc_json_plain_get_property_api<string | number | InlineStyle>(style, key);
    if (value === undefined || value === null) continue;
    if (typeof value === "number" || typeof value === "string") {
      declarations += inlineDeclaration(key, value);
    } else if (key === ":active" || key === ":hover") {
      variants += inlineRules(value, selector + key);
    } else if (inlineMedia(key)) {
      const nested = inlineRules(value, selector);
      if (nested.length > 0) variants += key + "{" + nested + "}";
    }
  }
  if (declarations.length === 0) return variants;
  return selector + "{" + declarations + "}" + variants;
}

export function inlineStyleCss(style: InlineStyle, selector: string): string {
  const prefixed = selector.startsWith(".") || selector.startsWith("#");
  if (inlineIdentifier(prefixed ? selector.slice(1) : selector) === false) return "";
  return inlineRules(style, selector);
}
