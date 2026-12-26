// Propriedades customizadas (CSS Custom Properties 1): `--nome: valor` e `var(--nome[, fallback])`.
//
// O que mora aqui e PURO e independe de DOM/layout: o texto da substituicao e a tabela de
// ambientes. Quem decide QUAIS declaracoes `--x` valem para um elemento (cascata por
// especificidade/ordem/!important) e o motor (ts-native-ui-engine); ele entrega os pares
// nome/valor cru do elemento a `extendCustomEnv` e recebe um id de ambiente.
//
// Ambiente = lista encadeada INTERNADA: cada no e (pai, nome, valor, valido). Dois elementos com
// as mesmas propriedades herdadas e proprias caem no MESMO id — e esse id entra na chave do cache
// de estilo resolvido do motor, entao a resolucao de `var()` e memoizada por estilo, nao por
// elemento nem por quadro. O ambiente 0 e o vazio. `--x` herda: o elemento filho parte do
// ambiente do pai e empilha as proprias por cima (a mais interna vence no `customEnvLookup`).
import { isNameChar } from "../utils/char";
import { startsWithIgnoreCase, trim } from "../utils/string";

// Valor guardado em `Declaration.value` das declaracoes cujo texto usa `var()`: a substituicao
// depende do ambiente do elemento, entao o parse deixa a declaracao CRUA e o motor resolve.
export const VAR_PENDING_VALUE = "var()";

const envParents: number[] = [-1];
const envNames: string[] = [""];
const envValues: string[] = [""];
const envValid: boolean[] = [true];

const MAX_VAR_DEPTH = 32;

export function textUsesVar(text: string): boolean {
  let i = 0;
  while (i + 3 < text.length) {
    if (
      (text.charCodeAt(i) === 118 || text.charCodeAt(i) === 86) &&
      startsWithIgnoreCase(text, i, "var(") &&
      (i === 0 || !isNameChar(text.charCodeAt(i - 1)))
    ) {
      return true;
    }
    i += 1;
  }
  return false;
}

export function isCustomPropertyName(name: string): boolean {
  return name.length > 2 && name.charCodeAt(0) === 45 && name.charCodeAt(1) === 45;
}

function internEnv(parent: number, name: string, value: string, valid: boolean): number {
  let i = envParents.length - 1;
  while (i > 0) {
    if (envParents[i] === parent && envNames[i] === name && envValues[i] === value && envValid[i] === valid) return i;
    i -= 1;
  }
  envParents.push(parent);
  envNames.push(name);
  envValues.push(value);
  envValid.push(valid);
  return envParents.length - 1;
}

// No do ambiente `env` (ou de um ancestral) que define `name`; -1 se nenhum.
export function customEnvLookup(env: number, name: string): number {
  let at = env;
  while (at > 0) {
    if (envNames[at] === name) return at;
    at = envParents[at] ?? 0;
  }
  return -1;
}

export function customEnvValue(node: number): string {
  return envValues[node] ?? "";
}

export function customEnvIsValid(node: number): boolean {
  return envValid[node] === true;
}

// ---- substituicao ---------------------------------------------------------------------------

// Contexto da substituicao em curso (modulo, nao reentrante: a substituicao nao se chama de fora).
let subEnv = 0;
let subNames: string[] = [];
let subRaws: string[] = [];
let subResolved: string[] = [];
let subState: number[] = []; // 0 nao visitado, 1 em resolucao, 2 pronto
let subOk: boolean[] = [];
let subCycle: boolean[] = [];

function findClosingParen(text: string, openAt: number): number {
  let depth = 0;
  let quote = 0;
  let i = openAt;
  while (i < text.length) {
    const code = text.charCodeAt(i);
    if (quote !== 0) {
      if (code === 92) i += 1;
      else if (code === quote) quote = 0;
    } else if (code === 34 || code === 39) quote = code;
    else if (code === 40) depth += 1;
    else if (code === 41) {
      depth -= 1;
      if (depth === 0) return i;
    }
    i += 1;
  }
  return -1;
}

function findTopLevelComma(text: string, from: number, to: number): number {
  let depth = 0;
  let quote = 0;
  let i = from;
  while (i < to) {
    const code = text.charCodeAt(i);
    if (quote !== 0) {
      if (code === 92) i += 1;
      else if (code === quote) quote = 0;
    } else if (code === 34 || code === 39) quote = code;
    else if (code === 40) depth += 1;
    else if (code === 41) depth -= 1;
    else if (code === 44 && depth === 0) return i;
    i += 1;
  }
  return -1;
}

function ownIndexOf(name: string): number {
  let i = 0;
  while (i < subNames.length) {
    if (subNames[i] === name) return i;
    i += 1;
  }
  return -1;
}

// Valor de `name` visivel agora: primeiro as proprias do elemento em construcao, depois o ambiente.
// null = indefinida ou invalida (guaranteed-invalid).
function lookupForSubstitution(name: string, depth: number): string | null {
  const own = ownIndexOf(name);
  if (own >= 0) {
    if (subState[own] === 1) {
      subCycle[own] = true;
      return null;
    }
    if (subState[own] === 0) resolveOwn(own, depth + 1);
    if (subOk[own] !== true) return null;
    return subResolved[own] ?? "";
  }
  const node = customEnvLookup(subEnv, name);
  if (node < 0 || !customEnvIsValid(node)) return null;
  return customEnvValue(node);
}

// Substitui todos os `var()` de `text`. null = invalido no tempo de valor computado.
function substitute(text: string, depth: number): string | null {
  if (depth > MAX_VAR_DEPTH) return null;
  let out = "";
  let i = 0;
  while (i < text.length) {
    const code = text.charCodeAt(i);
    if (
      (code === 118 || code === 86) &&
      startsWithIgnoreCase(text, i, "var(") &&
      (i === 0 || !isNameChar(text.charCodeAt(i - 1)))
    ) {
      const close = findClosingParen(text, i + 3);
      if (close < 0) return null;
      const comma = findTopLevelComma(text, i + 4, close);
      const nameEnd = comma < 0 ? close : comma;
      const name = trim(text.slice(i + 4, nameEnd));
      if (!isCustomPropertyName(name)) return null;
      const found = lookupForSubstitution(name, depth);
      if (found !== null) out += found;
      else if (comma >= 0) {
        const fallback = substitute(text.slice(comma + 1, close), depth + 1);
        if (fallback === null) return null;
        out += trim(fallback);
      } else return null;
      i = close + 1;
      continue;
    }
    out += text.charAt(i);
    i += 1;
  }
  return out;
}

function resolveOwn(index: number, depth: number): void {
  subState[index] = 1;
  const resolved = substitute(subRaws[index] ?? "", depth);
  subState[index] = 2;
  if (resolved === null || subCycle[index] === true) {
    subOk[index] = false;
    subResolved[index] = "";
    return;
  }
  subOk[index] = true;
  subResolved[index] = trim(resolved);
}

// Resolve `var()` num valor de propriedade comum no ambiente do elemento. undefined = invalido
// no tempo de valor computado (a propriedade cai no valor herdado/inicial).
export function resolveVarText(text: string, env: number): string | undefined {
  subEnv = env;
  subNames = [];
  subRaws = [];
  subResolved = [];
  subState = [];
  subOk = [];
  subCycle = [];
  const resolved = substitute(text, 0);
  if (resolved === null) return undefined;
  return trim(resolved);
}

// Empilha as propriedades proprias de um elemento (`names`/`raws` ja vencedoras da cascata, uma
// por nome) sobre o ambiente do pai. `var()` entre elas e resolvido aqui; ciclo => invalidas.
export function extendCustomEnv(parent: number, names: string[], raws: string[]): number {
  if (names.length === 0) return parent;
  subEnv = parent;
  subNames = names;
  subRaws = raws;
  subResolved = [];
  subState = [];
  subOk = [];
  subCycle = [];
  let i = 0;
  while (i < names.length) {
    subResolved.push("");
    subState.push(0);
    subOk.push(false);
    subCycle.push(false);
    i += 1;
  }
  i = 0;
  while (i < names.length) {
    if (subState[i] === 0) resolveOwn(i, 0);
    i += 1;
  }
  let env = parent;
  i = 0;
  while (i < names.length) {
    const ok = subOk[i] === true && subCycle[i] !== true;
    env = internEnv(env, names[i] ?? "", ok ? subResolved[i] ?? "" : "", ok);
    i += 1;
  }
  subNames = [];
  subRaws = [];
  return env;
}
