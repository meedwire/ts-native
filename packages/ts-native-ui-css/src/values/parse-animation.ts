import type { Declaration } from "../types";
import { createDeclaration } from "../stylesheet/declarations";
import { splitSpaceTopLevel, splitTopLevel } from "../utils/split";
import { isGeneralWord, lower, startsWithIgnoreCase, trim } from "../utils/string";
import { parseValue } from "./parse-value";

// CSS Transitions 1 e CSS Animations 1: os atalhos `transition` e `animation` viram os longhands
// (`transition-property|duration|delay|timing-function`, `animation-name|duration|delay|
// timing-function|iteration-count|direction|fill-mode|play-state`). Cada longhand guarda a LISTA em
// texto (itens separados por `, `): quem a interpreta e o motor de movimento do pacote web.
// Como nos demais atalhos (`deriveBackgroundDeclarations`), os longhands entram DEPOIS das declaracoes
// da regra e um longhand escrito depois do atalho na mesma regra vence.

const MOTION_TRANSITION_LONGHANDS = [
  "transition-property",
  "transition-duration",
  "transition-timing-function",
  "transition-delay",
];

const MOTION_ANIMATION_LONGHANDS = [
  "animation-name",
  "animation-duration",
  "animation-timing-function",
  "animation-delay",
  "animation-iteration-count",
  "animation-direction",
  "animation-fill-mode",
  "animation-play-state",
];

export function motionIsTimeToken(token: string): boolean {
  const text = lower(token);
  let end = text.length;
  if (end >= 2 && text.slice(end - 2) === "ms") end -= 2;
  else if (end >= 1 && text.charCodeAt(end - 1) === 115) end -= 1;
  else return false;
  if (end === 0) return false;
  let digits = 0;
  let dots = 0;
  let i = 0;
  const first = text.charCodeAt(0);
  if (first === 43 || first === 45) i = 1;
  while (i < end) {
    const code = text.charCodeAt(i);
    if (code === 46) dots += 1;
    else if (code >= 48 && code <= 57) digits += 1;
    else return false;
    i += 1;
  }
  return digits > 0 && dots <= 1;
}

export function motionIsEasingToken(token: string): boolean {
  const text = lower(token);
  if (text === "linear" || text === "ease" || text === "ease-in" || text === "ease-out" || text === "ease-in-out" || text === "step-start" || text === "step-end") return true;
  return startsWithIgnoreCase(text, 0, "cubic-bezier(") || startsWithIgnoreCase(text, 0, "steps(") || startsWithIgnoreCase(text, 0, "linear(");
}

function motionIsNumberToken(token: string): boolean {
  if (token.length === 0) return false;
  let digits = 0;
  let dots = 0;
  let i = 0;
  const first = token.charCodeAt(0);
  if (first === 43 || first === 45) i = 1;
  while (i < token.length) {
    const code = token.charCodeAt(i);
    if (code === 46) dots += 1;
    else if (code >= 48 && code <= 57) digits += 1;
    else return false;
    i += 1;
  }
  return digits > 0 && dots <= 1;
}

function motionIsDirection(text: string): boolean {
  return text === "normal" || text === "reverse" || text === "alternate" || text === "alternate-reverse";
}

function motionIsFillMode(text: string): boolean {
  return text === "none" || text === "forwards" || text === "backwards" || text === "both";
}

function motionIsPlayState(text: string): boolean {
  return text === "running" || text === "paused";
}

function motionJoin(items: string[]): string {
  let out = "";
  let i = 0;
  while (i < items.length) {
    if (i > 0) out += ", ";
    out += items[i] ?? "";
    i += 1;
  }
  return out;
}

// `<single-transition> = [ none | <property> ] || <time> || <easing> || <time>`. Devolve null quando a
// camada e invalida (a declaracao inteira cai).
function motionTransitionLayers(raw: string): string[][] | null {
  const layers = splitTopLevel(raw, 44);
  const properties: string[] = [];
  const durations: string[] = [];
  const timings: string[] = [];
  const delays: string[] = [];
  let layerIndex = 0;
  while (layerIndex < layers.length) {
    const tokens = splitSpaceTopLevel(trim(layers[layerIndex] ?? ""));
    if (tokens.length === 0) return null;
    let property = "";
    let duration = "";
    let delay = "";
    let timing = "";
    let tokenIndex = 0;
    while (tokenIndex < tokens.length) {
      const token = tokens[tokenIndex] ?? "";
      if (motionIsTimeToken(token)) {
        if (duration === "") duration = lower(token);
        else if (delay === "") delay = lower(token);
        else return null;
      } else if (motionIsEasingToken(token)) {
        if (timing !== "") return null;
        timing = lower(token);
      } else {
        if (property !== "") return null;
        property = lower(token);
      }
      tokenIndex += 1;
    }
    properties.push(property === "" ? "all" : property);
    durations.push(duration === "" ? "0s" : duration);
    timings.push(timing === "" ? "ease" : timing);
    delays.push(delay === "" ? "0s" : delay);
    layerIndex += 1;
  }
  return [properties, durations, timings, delays];
}

function motionAnimationLayers(raw: string): string[][] | null {
  const layers = splitTopLevel(raw, 44);
  const names: string[] = [];
  const durations: string[] = [];
  const timings: string[] = [];
  const delays: string[] = [];
  const counts: string[] = [];
  const directions: string[] = [];
  const fills: string[] = [];
  const states: string[] = [];
  let layerIndex = 0;
  while (layerIndex < layers.length) {
    const tokens = splitSpaceTopLevel(trim(layers[layerIndex] ?? ""));
    if (tokens.length === 0) return null;
    let name = "";
    let duration = "";
    let delay = "";
    let timing = "";
    let count = "";
    let direction = "";
    let fill = "";
    let state = "";
    let tokenIndex = 0;
    while (tokenIndex < tokens.length) {
      const token = tokens[tokenIndex] ?? "";
      const text = lower(token);
      if (motionIsTimeToken(token)) {
        if (duration === "") duration = text;
        else if (delay === "") delay = text;
        else return null;
      } else if (motionIsEasingToken(token)) {
        if (timing !== "") return null;
        timing = text;
      } else if (text === "infinite" || motionIsNumberToken(text)) {
        if (count !== "") return null;
        count = text;
      } else if (motionIsDirection(text)) {
        if (direction !== "") return null;
        direction = text;
      } else if (motionIsPlayState(text)) {
        if (state !== "") return null;
        state = text;
      } else if (motionIsFillMode(text) && (text !== "none" || name !== "" || tokens.length > 1)) {
        // `none` sozinho e o NOME `none`; com outras palavras vale como fill-mode se o nome ja veio.
        if (fill !== "") return null;
        fill = text;
      } else {
        if (name !== "") return null;
        name = token;
      }
      tokenIndex += 1;
    }
    names.push(name === "" ? "none" : name);
    durations.push(duration === "" ? "0s" : duration);
    timings.push(timing === "" ? "ease" : timing);
    delays.push(delay === "" ? "0s" : delay);
    counts.push(count === "" ? "1" : count);
    directions.push(direction === "" ? "normal" : direction);
    fills.push(fill === "" ? "none" : fill);
    states.push(state === "" ? "running" : state);
    layerIndex += 1;
  }
  return [names, durations, timings, delays, counts, directions, fills, states];
}

function motionDeriveShorthand(
  declarations: Declaration[],
  shorthand: string,
  longhands: string[],
  layers: (raw: string) => string[][] | null,
): Declaration[] {
  let shorthandIndex = -1;
  let index = 0;
  while (index < declarations.length) {
    const declaration = declarations[index];
    if (declaration !== undefined && declaration.property === shorthand) shorthandIndex = index;
    index += 1;
  }
  if (shorthandIndex < 0) return [];
  const source = declarations[shorthandIndex];
  // A general word goes to the longhands as it is.
  if (source === undefined || isGeneralWord(source.rawValue)) return [];
  const columns = layers(trim(source.rawValue));
  if (columns === null) return [];
  const out: Declaration[] = [];
  let slotIndex = 0;
  while (slotIndex < longhands.length) {
    const property = longhands[slotIndex] ?? "";
    const column = columns[slotIndex] ?? [];
    let overridden = false;
    let later = shorthandIndex + 1;
    while (later < declarations.length) {
      const candidate = declarations[later];
      if (candidate !== undefined && candidate.property === property && (candidate.important || !source.important)) overridden = true;
      later += 1;
    }
    if (!overridden) {
      const text = motionJoin(column);
      out.push(createDeclaration(property, text, parseValue(property, text), source.important));
    }
    slotIndex += 1;
  }
  return out;
}

export function deriveMotionDeclarations(declarations: Declaration[]): Declaration[] {
  const transition = motionDeriveShorthand(declarations, "transition", MOTION_TRANSITION_LONGHANDS, motionTransitionLayers);
  const animation = motionDeriveShorthand(declarations, "animation", MOTION_ANIMATION_LONGHANDS, motionAnimationLayers);
  if (animation.length === 0) return transition;
  let i = 0;
  while (i < animation.length) {
    const item = animation[i];
    if (item !== undefined) transition.push(item);
    i += 1;
  }
  return transition;
}
