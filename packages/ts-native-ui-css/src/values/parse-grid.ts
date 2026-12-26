import "native:string";
import type { ParsedValue } from "../types";
import { isWhitespace } from "../utils/char";
import { splitTopLevel } from "../utils/split";
import { lower, trim } from "../utils/string";
import { isMathFunctionText } from "./parse-math";
import { parseLength } from "./parse-length";
import { parseNumber } from "./parse-number";

// CSS Grid 1: as listas de trilhas, as areas com nome, as linhas onde um item fica e os atalhos.
// Quem le e o motor, uma vez por estilo; aqui so entra o que a folha ja aceitou (`gridValueHolds`).

// Uma trilha. FR negativo = nao e flexivel. LIMIT = o argumento de `fit-content()`.
export interface GridTrack {
  min: ParsedValue;
  max: ParsedValue;
  fr: number;
  limit: ParsedValue | undefined;
}
// NAMES tem uma entrada por linha (uma a mais que as trilhas). AT e a posicao de `repeat(auto-fill | auto-fit, ...)`,
// -1 = nao ha; as trilhas dele ficam em REPEATED, fora de TRACKS.
export interface GridTrackList {
  tracks: GridTrack[];
  names: string[][];
  at: number;
  repeated: GridTrack[];
  repeatedNames: string[][];
  fit: boolean;
}
// LINE 0 = nenhuma; SPAN 0 = nao e um span. `auto` tem os dois 0 e nenhum nome.
export interface GridLine { line: number; span: number; name: string }
export interface GridArea { name: string; row: number; column: number; rowEnd: number; columnEnd: number }
export interface GridAreas { rows: number; columns: number; areas: GridArea[] }
export interface GridTemplateParts { rows: string; columns: string; areas: string; autoRows: string; autoColumns: string; flow: string }

const autoValue: ParsedValue = { kind: "keyword", value: "auto" };

// Palavras, funcoes inteiras, `[nomes]`, "textos" e `/`.
function gridTokens(text: string): string[] | undefined {
  const out: string[] = [];
  let i = 0;
  while (i < text.length) {
    const code = text.charCodeAt(i), start = i;
    if (isWhitespace(code)) { i += 1; continue; }
    if (code === 47) { out.push("/"); i += 1; continue; }
    if (code === 91 || code === 34 || code === 39) {
      const close = code === 91 ? 93 : code;
      i += 1;
      while (i < text.length && text.charCodeAt(i) !== close) i += 1;
      if (i >= text.length) return undefined;
      i += 1;
      out.push(text.slice(start, i));
      continue;
    }
    let depth = 0;
    while (i < text.length) {
      const c = text.charCodeAt(i);
      if (c === 40) depth += 1;
      else if (c === 41) { depth -= 1; if (depth < 0) return undefined; }
      else if (depth === 0 && (isWhitespace(c) || c === 47 || c === 91 || c === 34 || c === 39)) break;
      i += 1;
    }
    if (depth !== 0) return undefined;
    out.push(text.slice(start, i));
  }
  return out;
}

function wordsIn(text: string): string[] { return text.split(" ").filter((word) => word.length > 0); }
function functionBody(token: string, name: string): string | undefined {
  if (token.length < name.length + 2 || token.charCodeAt(name.length) !== 40 || lower(token.slice(0, name.length)) !== name) return undefined;
  return token.slice(name.length + 1, token.length - 1);
}
function gridLength(text: string): ParsedValue | undefined {
  const value = parseLength(text);
  if (value === null || (value.value < 0 && !isMathFunctionText(text))) return undefined;
  return value;
}
// Um dos lados de uma trilha, sem `fr`.
function gridBreadth(text: string): ParsedValue | undefined {
  const word = lower(text);
  if (word === "auto" || word === "min-content" || word === "max-content") return { kind: "keyword", value: word };
  return gridLength(text);
}
function flexOf(text: string): number {
  const word = lower(text);
  if (!word.endsWith("fr")) return -1;
  const value = parseNumber(word.slice(0, word.length - 2));
  return value === null || value < 0 ? -1 : value;
}
function parseTrack(token: string): GridTrack | undefined {
  const fr = flexOf(token);
  if (fr >= 0) return { min: autoValue, max: autoValue, fr, limit: undefined };
  const both = functionBody(token, "minmax");
  if (both !== undefined) {
    const sides = splitTopLevel(both, 44), first = sides[0], second = sides[1];
    if (sides.length !== 2 || first === undefined || second === undefined) return undefined;
    const min = gridBreadth(first), share = flexOf(second), max = share >= 0 ? autoValue : gridBreadth(second);
    return min === undefined || max === undefined ? undefined : { min, max, fr: share, limit: undefined };
  }
  const fitted = functionBody(token, "fit-content");
  if (fitted !== undefined) {
    const limit = gridLength(trim(fitted));
    return limit === undefined ? undefined : { min: autoValue, max: { kind: "keyword", value: "max-content" }, fr: -1, limit };
  }
  const size = gridBreadth(token);
  return size === undefined ? undefined : { min: size, max: size, fr: -1, limit: undefined };
}
function isFixedTrack(track: GridTrack): boolean { return track.limit === undefined && (track.min.kind === "length" || (track.fr < 0 && track.max.kind === "length")); }

interface TrackRun { tracks: GridTrack[]; names: string[][] }
function addNames(run: TrackRun, names: string[]): void {
  const last = run.names[run.names.length - 1];
  if (last !== undefined) for (const name of names) last.push(name);
}
function addTrack(run: TrackRun, track: GridTrack): void { run.tracks.push(track); run.names.push([]); }
function namesOfToken(token: string): string[] { return wordsIn(token.slice(1, token.length - 1)); }

// `simple`: a lista de `grid-auto-*`, sem nomes nem `repeat()`.
export function parseGridTracks(raw: string, simple: boolean): GridTrackList | undefined {
  const text = trim(raw), out: GridTrackList = { tracks: [], names: [[]], at: -1, repeated: [], repeatedNames: [], fit: false };
  if (!simple && lower(text) === "none") return out;
  const tokens = gridTokens(text);
  if (tokens === undefined || tokens.length === 0) return undefined;
  const run: TrackRun = { tracks: out.tracks, names: out.names };
  let named = false;
  for (const token of tokens) {
    if (token.startsWith("[")) {
      if (simple || named) return undefined;
      named = true;
      addNames(run, namesOfToken(token));
      continue;
    }
    named = false;
    const body = simple ? undefined : functionBody(token, "repeat");
    if (body === undefined) {
      const track = parseTrack(token);
      if (track === undefined) return undefined;
      addTrack(run, track);
      continue;
    }
    const comma = body.indexOf(",");
    if (comma < 0) return undefined;
    const how = lower(trim(body.slice(0, comma))), inner = gridTokens(body.slice(comma + 1)), part: TrackRun = { tracks: [], names: [[]] };
    if (inner === undefined) return undefined;
    for (const piece of inner) {
      if (piece.startsWith("[")) { addNames(part, namesOfToken(piece)); continue; }
      const track = parseTrack(piece);
      if (track === undefined) return undefined;
      addTrack(part, track);
    }
    if (part.tracks.length === 0) return undefined;
    if (how === "auto-fill" || how === "auto-fit") {
      if (out.at >= 0) return undefined;
      for (const track of part.tracks) if (!isFixedTrack(track)) return undefined;
      out.at = out.tracks.length;
      out.repeated = part.tracks;
      out.repeatedNames = part.names;
      out.fit = how === "auto-fit";
      continue;
    }
    const times = parseNumber(how);
    if (times === null || times < 1 || Math.floor(times) !== times) return undefined;
    for (let i = 0; i < times && out.tracks.length < 1000; i++) {
      addNames(run, part.names[0] ?? []);
      for (let k = 0; k < part.tracks.length; k++) {
        const track = part.tracks[k];
        if (track !== undefined) addTrack(run, track);
        addNames(run, part.names[k + 1] ?? []);
      }
    }
  }
  // Ao lado de um auto-repeat so cabem trilhas de tamanho conhecido.
  if (out.at >= 0) for (const track of out.tracks) if (!isFixedTrack(track)) return undefined;
  return out.tracks.length === 0 && out.at < 0 ? undefined : out;
}

export function parseGridAreas(raw: string): GridAreas | undefined {
  const text = trim(raw), out: GridAreas = { rows: 0, columns: 0, areas: [] };
  if (lower(text) === "none") return out;
  const tokens = gridTokens(text);
  if (tokens === undefined || tokens.length === 0) return undefined;
  for (const token of tokens) {
    const quote = token.charCodeAt(0);
    if (quote !== 34 && quote !== 39) return undefined;
    const cells = wordsIn(token.slice(1, token.length - 1));
    if (cells.length === 0 || (out.rows > 0 && cells.length !== out.columns)) return undefined;
    out.columns = cells.length;
    const row = out.rows;
    out.rows += 1;
    let i = 0;
    while (i < cells.length) {
      const name = cells[i] ?? ".", start = i;
      while (i < cells.length && cells[i] === name) i += 1;
      if (name.startsWith(".")) continue;
      const known = out.areas.find((area) => area.name === name);
      if (known === undefined) { out.areas.push({ name, row, column: start, rowEnd: row + 1, columnEnd: i }); continue; }
      if (known.rowEnd !== row || known.column !== start || known.columnEnd !== i) return undefined;
      known.rowEnd = row + 1;
    }
  }
  return out;
}

function isWholeNumber(text: string): boolean { const value = parseNumber(text); return value !== null && Math.floor(value) === value; }
export function parseGridLine(raw: string): GridLine | undefined {
  const words = wordsIn(trim(raw)), out: GridLine = { line: 0, span: 0, name: "" };
  if (words.length === 1 && lower(words[0] ?? "") === "auto") return out;
  let spans = false, count = 0, counted = false;
  for (const word of words) {
    if (lower(word) === "span") { if (spans) return undefined; spans = true; continue; }
    if (isWholeNumber(word)) {
      if (counted) return undefined;
      counted = true;
      count = parseNumber(word) ?? 0;
      if (count === 0) return undefined;
      continue;
    }
    const first = word.charCodeAt(0);
    if (out.name !== "" || lower(word) === "auto" || word.includes("(") || (first >= 48 && first <= 57) || first === 46 || first === 43) return undefined;
    out.name = word;
  }
  if (!counted && out.name === "") return undefined;
  if (!spans) { out.line = count; return out; }
  if (counted && count < 0) return undefined;
  out.span = counted ? count : 1;
  return out;
}

// As linhas de `grid-row`, `grid-column` (duas) e `grid-area` (quatro: linha, coluna, fim da linha, fim da coluna).
export function splitGridLines(raw: string, count: number): string[] | undefined {
  const parts = splitTopLevel(raw, 47).map((part) => trim(part)), out: string[] = [];
  if (parts.length === 0 || parts.length > count) return undefined;
  for (let i = 0; i < count; i++) {
    const given = parts[i];
    if (given !== undefined) {
      if (parseGridLine(given) === undefined) return undefined;
      out.push(given);
      continue;
    }
    // Um nome sozinho vale para o outro lado tambem.
    const from = out[i < 2 ? 0 : i - 2] ?? "auto", line = parseGridLine(from);
    out.push(line !== undefined && line.name !== "" && line.line === 0 && line.span === 0 ? from : "auto");
  }
  return out;
}

const noParts = (): GridTemplateParts => ({ rows: "none", columns: "none", areas: "none", autoRows: "auto", autoColumns: "auto", flow: "row" });
export function splitGridTemplate(raw: string): GridTemplateParts | undefined {
  const text = trim(raw), out = noParts();
  if (lower(text) === "none") return out;
  const tokens = gridTokens(text);
  if (tokens === undefined) return undefined;
  const slash = tokens.indexOf("/"), above = slash < 0 ? tokens : tokens.slice(0, slash), beside = slash < 0 ? [] : tokens.slice(slash + 1);
  if (slash >= 0 && beside.length === 0) return undefined;
  if (beside.length > 0) out.columns = beside.join(" ");
  if (!above.some((token) => token.startsWith("\"") || token.startsWith("'"))) {
    if (slash < 0 || above.length === 0) return undefined;
    out.rows = above.join(" ");
  } else {
    let rows = "", areas = "", sized = true;
    for (const token of above) {
      if (token.startsWith("\"") || token.startsWith("'")) {
        if (!sized) rows += " auto";
        areas += (areas === "" ? "" : " ") + token;
        sized = false;
      } else if (token.startsWith("[")) {
        if (!sized) { rows += " auto"; sized = true; }
        rows += " " + token;
      } else {
        if (sized) return undefined;
        rows += " " + token;
        sized = true;
      }
    }
    if (!sized) rows += " auto";
    out.rows = joinNames(trim(rows));
    out.areas = areas;
    if (parseGridAreas(areas) === undefined) return undefined;
  }
  return parseGridTracks(out.rows, false) === undefined || parseGridTracks(out.columns, false) === undefined ? undefined : out;
}
// `[a] [b]` e a mesma linha.
function joinNames(text: string): string { return text.split("] [").join(" "); }

export function splitGrid(raw: string): GridTemplateParts | undefined {
  const tokens = gridTokens(trim(raw));
  if (tokens === undefined) return undefined;
  const slash = tokens.indexOf("/"), flowAt = tokens.findIndex((token) => lower(token) === "auto-flow");
  if (flowAt < 0) return splitGridTemplate(raw);
  if (slash < 0) return undefined;
  const byRow = flowAt < slash, flowing = byRow ? tokens.slice(0, slash) : tokens.slice(slash + 1), fixed = (byRow ? tokens.slice(slash + 1) : tokens.slice(0, slash)).join(" ");
  const dense = flowing.some((token) => lower(token) === "dense"), sizes = flowing.filter((token) => lower(token) !== "dense" && lower(token) !== "auto-flow").join(" ");
  if (parseGridTracks(fixed, false) === undefined || (sizes !== "" && parseGridTracks(sizes, true) === undefined)) return undefined;
  const out = noParts();
  out.flow = (byRow ? "row" : "column") + (dense ? " dense" : "");
  if (byRow) { out.columns = fixed; if (sizes !== "") out.autoRows = sizes; } else { out.rows = fixed; if (sizes !== "") out.autoColumns = sizes; }
  return out;
}

export function isGridProperty(property: string): boolean { return property === "grid" || property.startsWith("grid-"); }
// Se o valor de uma propriedade `grid-*` vale. O que nao vale e descartado, e a declaracao de antes continua.
export function gridValueHolds(property: string, raw: string): boolean {
  const word = lower(trim(raw));
  if (word === "inherit" || word === "initial" || word === "unset" || word === "revert") return true;
  if (property === "grid-template-columns" || property === "grid-template-rows") return parseGridTracks(raw, false) !== undefined;
  if (property === "grid-auto-columns" || property === "grid-auto-rows") return parseGridTracks(raw, true) !== undefined;
  if (property === "grid-template-areas") return parseGridAreas(raw) !== undefined;
  if (property === "grid-auto-flow") return word === "row" || word === "column" || word === "dense" || word === "row dense" || word === "column dense" || word === "dense row" || word === "dense column";
  if (property === "grid-row" || property === "grid-column") return splitGridLines(raw, 2) !== undefined;
  if (property === "grid-area") return splitGridLines(raw, 4) !== undefined;
  if (property === "grid-template") return splitGridTemplate(raw) !== undefined;
  if (property === "grid") return splitGrid(raw) !== undefined;
  if (property === "grid-row-start" || property === "grid-row-end" || property === "grid-column-start" || property === "grid-column-end") return parseGridLine(raw) !== undefined;
  return false;
}
