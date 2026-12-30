import { joinTextChunks } from "../text/chunks.ts";
import { extendsLetter, isPictographic, isRegional } from "../text/letters.ts";
import "native:string";
import { markContentChanged } from "@meedwire/ts-native-ui";

// ---------------------------------------------------------------------------
// MODELO DE EDICAO DE TEXTO — neutro de plataforma.
//
// Da plataforma vem SO A ENTRADA. Tudo que decide o que a edicao faz — foco,
// conteudo do campo, posicao do cursor, o que backspace apaga — mora aqui, uma
// vez so, e e alcancavel por cena headless. Android, macOS e o terminal POS
// entregam eventos; nenhum deles decide semantica.
//
// PORQUE BYTES E NAO CODE POINTS: hoje toda string cruza a fronteira apenas no
// sentido app -> host, byte a byte (`ntui_command_*_char_code`). Nao existe
// canal host -> app para texto. Em vez de inventar marshalling de string no FFI,
// o host empilha os bytes UTF-8 da insercao num buffer de composicao e commita:
//
//   ntuiInputCompositionBegin()        limpa o buffer
//   ntuiInputCompositionPushByte(b)    um byte UTF-8
//   ntuiInputModelCompositionCommit()       insere no campo focado
//
// Isso serve IME de graca: cada atualizacao de composicao e um begin/push/commit,
// que e exatamente a forma de `NSTextInputClient.insertText` (macOS) e de
// `InputConnection.commitText` (Android).
// ---------------------------------------------------------------------------

// Teclas de EDICAO, neutras. A plataforma traduz o codigo nativo dela para um
// destes; nenhum codigo de tecla de sistema operacional aparece daqui pra dentro.
export const NTUI_INPUT_KEY_NONE = 0;
export const NTUI_INPUT_KEY_BACKSPACE = 1;
export const NTUI_INPUT_KEY_DELETE = 2;
export const NTUI_INPUT_KEY_LEFT = 3;
export const NTUI_INPUT_KEY_RIGHT = 4;
export const NTUI_INPUT_KEY_HOME = 5;
export const NTUI_INPUT_KEY_END = 6;
export const NTUI_INPUT_KEY_ENTER = 7;
export const NTUI_INPUT_KEY_TAB = 8;
export const NTUI_INPUT_KEY_ESCAPE = 9;
export const NTUI_INPUT_KEY_SELECT_ALL = 10;
// Up and down a line: only a field of several lines has where to go.
export const NTUI_INPUT_KEY_UP = 11;
export const NTUI_INPUT_KEY_DOWN = 12;

// Modificadores, em mascara de bits. SHIFT ESTENDE a selecao em vez de mover o
// cursor — e a unica diferenca entre navegar e selecionar.
export const NTUI_INPUT_MOD_SHIFT = 1;
export const NTUI_INPUT_MOD_CTRL = 2;
export const NTUI_INPUT_MOD_ALT = 4;
export const NTUI_INPUT_MOD_META = 8;

// Os verbos que MUDAM o campo tem nome `...Model...` de proposito. O nome publico
// (`ntuiInputInsertText` e companhia) e o wrapper de ts-native-ui-engine, que aplica
// a edicao AQUI e depois dispara `onInput`/`onChange` do app. O escopo de simbolo
// do compilador e plano: dois modulos nao podem exportar o mesmo nome.
let __ntui_input_focus_key = "";
let __ntui_input_caret = 0;
// ANCORA da selecao. A selecao vai de `anchor` ate `caret`, em qualquer ordem —
// selecionar da direita para a esquerda e tao valido quanto o contrario. Quando
// anchor === caret nao ha selecao, so cursor.
let __ntui_input_anchor = 0;
let __ntui_input_revision = 0;

// Chaves e valores em arrays paralelos. `native:map` teria sido o natural, mas o
// numero de campos editaveis numa tela e pequeno e a varredura linear evita a
// dependencia — e o caminho quente aqui e uma tecla por vez, nao um quadro.
const __ntui_input_keys: string[] = [];
const __ntui_input_values: string[] = [];
// Revisao POR CAMPO. A revisao global diz "alguma coisa mudou"; ela sozinha faz o
// render repatchar TODO campo da tela a cada tecla — num formulario de dez campos,
// nove desses patches sao trabalho jogado fora (quatro comandos reescritos e uma
// medicao de texto, por campo, por tecla). Com a revisao por campo, uma tecla e
// O(1) no numero de campos.
const __ntui_input_revisions: number[] = [];

let __ntui_input_composition = "";
let __ntui_input_chunks: string[] = [];
// A letra que os bytes do host estao formando, e quantos bytes faltam para ela.
let __ntui_input_letter = 0;
let __ntui_input_left = 0;
// TEXTO PROVISORIO do IME (marked text). Fica GUARDADO a parte do valor do campo:
// ele ainda nao foi confirmado e um `undo` nao deveria ve-lo. O render intercala
// na posicao do cursor e sublinha, para o usuario ver o que esta compondo.
let __ntui_input_marked = "";
let __ntui_input_marked_at = 0;

// O que uma pessoa esta escrevendo, para outra pagina ter o seu enquanto esta espera (`box-tree/seats.ts`).
export interface NtuiTyping { key: string; caret: number; anchor: number; composition: string; chunks: string[]; letter: number; left: number; marked: string; markedAt: number; on: boolean; touched: boolean }
export const NTUI_NOT_TYPING: NtuiTyping = { key: "", caret: 0, anchor: 0, composition: "", chunks: [], letter: 0, left: 0, marked: "", markedAt: 0, on: true, touched: false };
export function ntuiInputSwap(next: NtuiTyping): NtuiTyping {
  const was: NtuiTyping = {
    key: __ntui_input_focus_key, caret: __ntui_input_caret, anchor: __ntui_input_anchor, composition: __ntui_input_composition, chunks: __ntui_input_chunks,
    letter: __ntui_input_letter, left: __ntui_input_left, marked: __ntui_input_marked, markedAt: __ntui_input_marked_at, on: __ntui_input_caret_on, touched: __ntui_input_blink_interacted,
  };
  __ntui_input_focus_key = next.key;
  __ntui_input_caret = next.caret;
  __ntui_input_anchor = next.anchor;
  __ntui_input_composition = next.composition;
  __ntui_input_chunks = next.chunks.slice();
  __ntui_input_letter = next.letter;
  __ntui_input_left = next.left;
  __ntui_input_marked = next.marked;
  __ntui_input_marked_at = next.markedAt;
  __ntui_input_caret_on = next.on;
  __ntui_input_blink_interacted = next.touched;
  return was;
}

function __ntui_input_bump_key(key: string): void {
  const slot = __ntui_input_slot(key);
  if (slot < 0) return;
  __ntui_input_revisions[slot] = (__ntui_input_revisions[slot] as number) + 1;
}

// PISCAR DO CURSOR (como o campo do sistema). O motor nao tem relogio: o host chama `ntuiInputBlinkTick` a cada ~500 ms ENQUANTO ha campo
// focado (um timer de uma disparada por vez, nenhum quadro com o app parado e sem foco). Qualquer interacao (tecla, clique, foco, seta) acende
// o cursor e adia a proxima apagada em um tempo: a pessoa que digita nunca ve o cursor sumir debaixo dos dedos.
let __ntui_input_caret_on = true;
let __ntui_input_blink_interacted = false;

// O cursor esta na fase acesa do pisca? O render usa isto como largura do retangulo do cursor (0 quando apagado).
export function ntuiInputCaretOn(): boolean {
  return __ntui_input_caret_on;
}

// Um passo do relogio de pisca. Devolve 1 se o cursor MUDOU de fase (o host redesenha UMA vez), 0 se nada a pintar: sem campo focado ou
// com interacao desde o ultimo passo (so acende/mantem aceso).
export function ntuiInputBlinkTick(): number {
  if (__ntui_input_focus_key.length === 0) return 0;
  if (__ntui_input_blink_interacted) {
    __ntui_input_blink_interacted = false;
    return 0;
  }
  __ntui_input_caret_on = !__ntui_input_caret_on;
  __ntui_input_bump_key(__ntui_input_focus_key);
  __ntui_input_revision += 1;
  markContentChanged();
  return 1;
}

function __ntui_input_bump(): void {
  __ntui_input_caret_on = true;
  __ntui_input_blink_interacted = true;
  // O campo focado e sempre o afetado pelas mudancas de cursor/selecao/valor. Foco
  // e desfoco bumpam os DOIS campos envolvidos no proprio ponto de troca, senao o
  // campo que perdeu o foco continuaria desenhando o cursor.
  if (__ntui_input_focus_key.length > 0) __ntui_input_bump_key(__ntui_input_focus_key);
  __ntui_input_revision += 1;
  // O que a tela mostra MUDOU. Sem este bump o rebuild memoizado reusa a
  // subarvore do campo — do ponto de vista do grafo reativo nada mudou — e o
  // texto digitado nunca chega a tela, mesmo com o buffer certo.
  markContentChanged();
}

function __ntui_input_slot(key: string): number {
  let index = 0;
  while (index < __ntui_input_keys.length) {
    if (__ntui_input_keys[index] === key) return index;
    index += 1;
  }
  return -1;
}

/** How many fields have a value here. */
export function ntuiInputCount(): number {
  return __ntui_input_keys.length;
}

export function ntuiInputHasValue(key: string): boolean {
  return __ntui_input_slot(key) >= 0;
}

export function ntuiInputGetValue(key: string): string {
  const slot = __ntui_input_slot(key);
  if (slot < 0) return "";
  return __ntui_input_values[slot] as string;
}

export function ntuiInputModelSetValue(key: string, value: string): void {
  if (key.length === 0) return;
  const slot = __ntui_input_slot(key);
  if (slot < 0) {
    __ntui_input_keys.push(key);
    __ntui_input_values.push(value);
    __ntui_input_revisions.push(1);
  } else {
    __ntui_input_values[slot] = value;
    __ntui_input_revisions[slot] = (__ntui_input_revisions[slot] as number) + 1;
  }
  if (key === __ntui_input_focus_key) {
    if (__ntui_input_caret > value.length) __ntui_input_caret = value.length;
    if (__ntui_input_anchor > value.length) __ntui_input_anchor = value.length;
  }
  __ntui_input_bump();
}

export function ntuiInputFocusedKey(): string {
  return __ntui_input_focus_key;
}

export function ntuiInputCaret(): number {
  return __ntui_input_caret;
}

export function ntuiInputAnchor(): number {
  return __ntui_input_anchor;
}

// Extremos ORDENADOS da selecao. O resto do sistema nao deveria se importar com
// a direcao em que ela foi feita.
export function ntuiInputSelectionStart(): number {
  return __ntui_input_anchor < __ntui_input_caret ? __ntui_input_anchor : __ntui_input_caret;
}

export function ntuiInputSelectionEnd(): number {
  return __ntui_input_anchor < __ntui_input_caret ? __ntui_input_caret : __ntui_input_anchor;
}

export function ntuiInputHasSelection(): boolean {
  return __ntui_input_anchor !== __ntui_input_caret;
}

// `seed` e o texto que o elemento ja mostrava (a prop `value` do JSX). O buffer
// so nasce no primeiro foco: enquanto ninguem editou o campo, quem manda e a
// arvore, e um app que re-renderiza com outro `value` continua no controle.
export function ntuiInputModelFocus(key: string, seed: string): void {
  if (key.length === 0) return;
  if (!ntuiInputHasValue(key)) {
    __ntui_input_keys.push(key);
    __ntui_input_values.push(seed);
    __ntui_input_revisions.push(1);
  }
  // O campo que PERDE o foco tambem muda na tela: ele para de desenhar o cursor.
  // Sem este bump ele ficaria com o cursor aceso ate o proximo rebuild.
  if (__ntui_input_focus_key.length > 0 && __ntui_input_focus_key !== key) {
    __ntui_input_bump_key(__ntui_input_focus_key);
  }
  __ntui_input_focus_key = key;
  __ntui_input_caret = ntuiInputGetValue(key).length;
  __ntui_input_anchor = __ntui_input_caret;
  __ntui_input_bump();
}

// Posiciona o cursor num indice de BYTE, colapsando a selecao. E o que um clique
// faz: o cursor vai para onde a pessoa apontou, nao para o fim do texto.
//
// O indice e alinhado para uma fronteira de caractere: cair no meio de um
// caractere multibyte partiria o proximo backspace e o campo mostraria lixo.
export function ntuiInputSetCaret(index: number): void {
  if (__ntui_input_focus_key.length === 0) return;
  ntuiInputBreakUndoGroup();
  const value = ntuiInputGetValue(__ntui_input_focus_key);
  const at = __ntui_input_align_boundary(value, __ntui_input_clamp(index, value.length));
  if (at === __ntui_input_caret && at === __ntui_input_anchor) return;
  __ntui_input_caret = at;
  __ntui_input_anchor = at;
  __ntui_input_bump();
}

// `setSelectionRange` do W3C: seleciona um intervalo por indice. `start > end` e
// normalizado, como no HTML.
export function ntuiInputSetSelection(start: number, end: number): void {
  if (__ntui_input_focus_key.length === 0) return;
  const value = ntuiInputGetValue(__ntui_input_focus_key);
  const from = __ntui_input_align_boundary(value, __ntui_input_clamp(start, value.length));
  const to = __ntui_input_align_boundary(value, __ntui_input_clamp(end, value.length));
  const lower = from < to ? from : to;
  const upper = from < to ? to : from;
  if (lower === __ntui_input_anchor && upper === __ntui_input_caret) return;
  __ntui_input_anchor = lower;
  __ntui_input_caret = upper;
  __ntui_input_bump();
}

// Seleciona de `anchor` ate `caret` PRESERVANDO a direcao (o cursor fica em `caret`, o ancora em `anchor`). E o que arrastar o mouse
// e shift+clique fazem: o lado que se mexe depois e o do cursor. `ntuiInputSetSelection` normaliza e perderia a direcao.
export function ntuiInputSetRange(anchor: number, caret: number): void {
  if (__ntui_input_focus_key.length === 0) return;
  ntuiInputBreakUndoGroup();
  const value = ntuiInputGetValue(__ntui_input_focus_key);
  const from = __ntui_input_align_boundary(value, __ntui_input_clamp(anchor, value.length));
  const to = __ntui_input_align_boundary(value, __ntui_input_clamp(caret, value.length));
  if (from === __ntui_input_anchor && to === __ntui_input_caret) return;
  __ntui_input_anchor = from;
  __ntui_input_caret = to;
  __ntui_input_bump();
}

// Recua ate a fronteira de caractere que contem `index`: o meio de uma letra
// nunca pode ser posicao de cursor.
function __ntui_input_align_boundary(value: string, index: number): number {
  return __ntui_input_boundary_at_or_before(value, index);
}

export function ntuiInputModelBlur(): void {
  if (__ntui_input_focus_key.length === 0) return;
  __ntui_input_bump_key(__ntui_input_focus_key);
  __ntui_input_focus_key = "";
  __ntui_input_caret = 0;
  __ntui_input_anchor = 0;
  __ntui_input_bump();
}

// ---------------------------------------------------------------------------
// GRAFEMA. O cursor, o Backspace e o Delete andam por CLUSTER DE GRAFEMA (UAX #29, o que a pessoa ve como "uma letra"): letra +
// acento combinante, emoji com tom de pele, sequencia ZWJ (familia), bandeira (dois indicadores regionais), CRLF. Antes andavam por
// code point, entao apagar "e" + acento combinante deixava o acento solto.
//
// Posicao e em unidades UTF-16 (`length`, `charCodeAt`), no nativo como no Bun: um emoji ocupa duas. O que cada code point e para os vizinhos esta em `text/letters.ts`, que a medida do texto tambem usa.
// ---------------------------------------------------------------------------
function __ntui_input_cp_len(value: string, index: number): number {
  const unit = value.charCodeAt(index);
  if (unit >= 0xd800 && unit < 0xdc00 && index + 1 < value.length) {
    const low = value.charCodeAt(index + 1);
    if (low >= 0xdc00 && low < 0xe000) return 2;
  }
  return 1;
}

function __ntui_input_cp_at(value: string, index: number): number {
  const unit = value.charCodeAt(index);
  if (unit >= 0xd800 && unit < 0xdc00 && index + 1 < value.length) {
    const low = value.charCodeAt(index + 1);
    if (low >= 0xdc00 && low < 0xe000) return 0x10000 + (unit - 0xd800) * 1024 + (low - 0xdc00);
  }
  return unit;
}

// Fim do cluster de grafema que COMECA em `index` (que e fronteira).
function __ntui_input_cluster_end(value: string, index: number): number {
  const limit = value.length;
  let at = index;
  const first = __ntui_input_cp_at(value, at);
  at += __ntui_input_cp_len(value, at);
  if (first === 13) {
    if (at < limit && value.charCodeAt(at) === 10) at += 1;
    return at;
  }
  if (first === 10 || first < 32) return at;
  if (isRegional(first)) {
    if (at < limit && isRegional(__ntui_input_cp_at(value, at))) at += __ntui_input_cp_len(value, at);
    // continua a aceitar Extend (variation selector) depois do par
  }
  const pictographic = isPictographic(first);
  let joinable = pictographic;
  while (at < limit) {
    const next = __ntui_input_cp_at(value, at);
    if (next === 0x200d) {
      at += __ntui_input_cp_len(value, at);
      // ZWJ + pictografico: a sequencia emoji continua (familia, profissao com genero, ...)
      if (joinable && at < limit && isPictographic(__ntui_input_cp_at(value, at))) {
        at += __ntui_input_cp_len(value, at);
        joinable = true;
      }
      continue;
    }
    if (!extendsLetter(next)) break;
    at += __ntui_input_cp_len(value, at);
  }
  return at;
}

// Inicio seguro para varrer ate `index`: no maximo 256 code points antes (sequencias reais sao bem menores), numa fronteira de code point.
function __ntui_input_scan_start(value: string, index: number): number {
  let start = index > 256 ? index - 256 : 0;
  if (start === 0) return 0;
  const unit = value.charCodeAt(start);
  if (unit >= 0xdc00 && unit < 0xe000) start -= 1;
  return start;
}

// Maior fronteira de grafema <= `index`.
function __ntui_input_boundary_at_or_before(value: string, index: number): number {
  if (index <= 0) return 0;
  if (index >= value.length) return value.length;
  let at = __ntui_input_scan_start(value, index);
  while (at < index) {
    const next = __ntui_input_cluster_end(value, at);
    if (next > index) return at;
    if (next <= at) return at;
    at = next;
  }
  return at;
}

export function ntuiInputPrevBoundary(value: string, index: number): number {
  if (index <= 0) return 0;
  const limit = value.length;
  const from = index > limit ? limit : index;
  let at = __ntui_input_scan_start(value, from);
  let last = at;
  while (at < from) {
    last = at;
    at = __ntui_input_cluster_end(value, at);
    if (at <= last) break;
  }
  // `last` e o inicio do cluster que termina em (ou cobre) `from`.
  return last;
}

export function ntuiInputNextBoundary(value: string, index: number): number {
  const limit = value.length;
  if (index >= limit) return limit;
  // `index` pode cair no meio de um cluster (p.ex. vindo de uma selecao antiga): comeca na fronteira anterior.
  const start = __ntui_input_boundary_at_or_before(value, index);
  const end = __ntui_input_cluster_end(value, start);
  return end > index ? end : limit;
}

function __ntui_input_slice(value: string, start: number, end: number): string {
  if (end <= start) return "";
  return value.slice(start, end);
}

export function ntuiInputCompositionBegin(): void {
  __ntui_input_composition = "";
  __ntui_input_left = 0;
  if (__ntui_input_chunks.length > 0) __ntui_input_chunks = [];
}

export function ntuiInputCompositionPushByte(byte: number): void {
  // Um byte por chamada e o que a chamada do host consegue carregar sem marshalling de
  // string. A letra entra no buffer quando o ultimo byte dela chega; byte fora do lugar e
  // ruido e nao entra.
  if (byte >= 0xc2 && byte <= 0xf4) {
    __ntui_input_left = byte < 0xe0 ? 1 : byte < 0xf0 ? 2 : 3;
    __ntui_input_letter = byte & (0x3f >> __ntui_input_left);
    return;
  }
  if (byte >= 0x80 && byte < 0xc0 && __ntui_input_left > 0) {
    __ntui_input_letter = __ntui_input_letter * 64 + (byte & 0x3f);
    __ntui_input_left -= 1;
    if (__ntui_input_left > 0) return;
  } else {
    __ntui_input_left = 0;
    if (byte < 0 || byte > 0x7f) return;
    __ntui_input_letter = byte;
  }
  if (__ntui_input_composition.length >= 64) {
    __ntui_input_chunks.push(__ntui_input_composition);
    __ntui_input_composition = "";
  }
  if (__ntui_input_letter <= 0x10ffff) __ntui_input_composition += String.fromCodePoint(__ntui_input_letter);
}

export function ntuiInputCompositionText(): string {
  return joinTextChunks(__ntui_input_chunks, __ntui_input_composition);
}

export function ntuiInputMarkedAt(): number {
  return __ntui_input_marked_at;
}

// Posicao do cursor no texto EXIBIDO. Durante a composicao o cursor fica DEPOIS do
// provisorio, como em qualquer campo de texto — `ntuiInputCaret` sozinho o poria
// antes, e o usuario veria o cursor atras do que acabou de compor.
export function ntuiInputDisplayCaret(): number {
  if (__ntui_input_marked.length === 0) return __ntui_input_caret;
  return __ntui_input_marked_at + __ntui_input_marked.length;
}

export function ntuiInputHasMarkedText(): boolean {
  return __ntui_input_marked.length > 0;
}

export function ntuiInputSetMarkedText(text: string): number {
  if (__ntui_input_focus_key.length === 0) return 0;
  // Marcar VAZIO sem composicao ativa e no-op. Sem esta guarda, o ramo de primeira
  // atualizacao rodaria e APAGARIA a selecao sem compor nada.
  if (text.length === 0 && __ntui_input_marked.length === 0) return 0;
  if (__ntui_input_marked.length === 0) {
    // Primeira atualizacao da composicao: ela comeca onde o cursor esta — e, se
    // havia selecao, substituindo o trecho selecionado.
    const current = ntuiInputGetValue(__ntui_input_focus_key);
    if (ntuiInputHasSelection()) __ntui_input_delete_selection(__ntui_input_focus_key, current);
    __ntui_input_marked_at = __ntui_input_caret;
  }
  __ntui_input_marked = text;
  __ntui_input_bump();
  return 1;
}

// Descarta o provisorio sem inserir nada (o IME cancelou a composicao).
export function ntuiInputClearMarkedText(): number {
  if (__ntui_input_marked.length === 0) return 0;
  __ntui_input_marked = "";
  __ntui_input_marked_at = 0;
  __ntui_input_bump();
  return 1;
}

// O texto REALMENTE visivel do campo: valor com o provisorio intercalado. E o que
// o render tem que desenhar; `ntuiInputGetValue` continua sendo o valor confirmado.
export function ntuiInputDisplayText(key: string): string {
  const value = ntuiInputGetValue(key);
  if (key !== __ntui_input_focus_key || __ntui_input_marked.length === 0) return value;
  const at = __ntui_input_clamp(__ntui_input_marked_at, value.length);
  return __ntui_input_slice(value, 0, at) + __ntui_input_marked + __ntui_input_slice(value, at, value.length);
}

export function ntuiInputModelInsertText(text: string): number {
  if (__ntui_input_focus_key.length === 0) return 0;
  if (text.length === 0) return 0;
  __ntui_input_begin_op(__ntui_input_focus_key, __NTUI_INPUT_OP_INSERT);
  const current = ntuiInputGetValue(__ntui_input_focus_key);
  // Digitar com texto selecionado SUBSTITUI a selecao. Inserir no cursor sem
  // apagar o trecho selecionado e o erro classico: o texto antigo fica lá.
  const start = __ntui_input_clamp(ntuiInputSelectionStart(), current.length);
  const end = __ntui_input_clamp(ntuiInputSelectionEnd(), current.length);
  const next = __ntui_input_slice(current, 0, start) + text + __ntui_input_slice(current, end, current.length);
  ntuiInputModelSetValue(__ntui_input_focus_key, next);
  __ntui_input_caret = start + text.length;
  __ntui_input_anchor = __ntui_input_caret;
  __ntui_input_bump();
  return 1;
}

function __ntui_input_clamp(value: number, limit: number): number {
  if (value < 0) return 0;
  return value > limit ? limit : value;
}

// Apaga o trecho selecionado e deixa o cursor onde ele comecava. Devolve 0 quando
// nao havia selecao, para o chamador seguir com o comportamento de tecla solta.
function __ntui_input_delete_selection(key: string, current: string): number {
  if (!ntuiInputHasSelection()) return 0;
  const start = __ntui_input_clamp(ntuiInputSelectionStart(), current.length);
  const end = __ntui_input_clamp(ntuiInputSelectionEnd(), current.length);
  ntuiInputModelSetValue(key, __ntui_input_slice(current, 0, start) + __ntui_input_slice(current, end, current.length));
  __ntui_input_caret = start;
  __ntui_input_anchor = start;
  __ntui_input_bump();
  return 1;
}

// ---------------------------------------------------------------------------
// FRONTEIRA DE PALAVRA.
//
// Andar de palavra em palavra e apagar a palavra anterior sao o que separa um
// campo utilizavel de um em que corrigir um e-mail digitado errado significa
// segurar a seta.
//
// As duas convencoes de plataforma DIFEREM e as duas estao certas:
//   macOS   Option+Direita  -> FIM da palavra
//   Windows Ctrl+Direita    -> INICIO da proxima palavra
// Para tras elas coincidem: inicio da palavra anterior. Quem manda o modificador
// e o host, entao cada plataforma recebe o seu comportamento sem o modelo saber
// em qual esta rodando.
//
// Byte >= 0x80 conta como letra: qualquer coisa acentuada ou fora do ASCII e
// parte de palavra. Sem isso "joao@dominio" pararia no "jo".
function __ntui_input_is_word_unit(unit: number): boolean {
  if (unit >= 48 && unit <= 57) return true;
  if (unit >= 65 && unit <= 90) return true;
  if (unit >= 97 && unit <= 122) return true;
  if (unit === 95) return true;
  return unit >= 0x80;
}

export function ntuiInputPrevWordBoundary(value: string, index: number): number {
  let cursor = __ntui_input_clamp(index, value.length);
  while (cursor > 0 && !__ntui_input_is_word_unit(value.charCodeAt(cursor - 1))) cursor -= 1;
  while (cursor > 0 && __ntui_input_is_word_unit(value.charCodeAt(cursor - 1))) cursor -= 1;
  return cursor;
}

// FIM da palavra (convencao macOS / Option+Direita).
export function ntuiInputNextWordEnd(value: string, index: number): number {
  let cursor = __ntui_input_clamp(index, value.length);
  while (cursor < value.length && !__ntui_input_is_word_unit(value.charCodeAt(cursor))) cursor += 1;
  while (cursor < value.length && __ntui_input_is_word_unit(value.charCodeAt(cursor))) cursor += 1;
  return cursor;
}

// INICIO da proxima palavra (convencao Windows / Ctrl+Direita).
export function ntuiInputNextWordStart(value: string, index: number): number {
  let cursor = __ntui_input_clamp(index, value.length);
  while (cursor < value.length && __ntui_input_is_word_unit(value.charCodeAt(cursor))) cursor += 1;
  while (cursor < value.length && !__ntui_input_is_word_unit(value.charCodeAt(cursor))) cursor += 1;
  return cursor;
}

// Seleciona a palavra que contem `index` — o que um duplo clique faz.
export function ntuiInputSelectWordAt(index: number): void {
  if (__ntui_input_focus_key.length === 0) return;
  const value = ntuiInputGetValue(__ntui_input_focus_key);
  const at = __ntui_input_clamp(index, value.length);
  let start = at;
  let end = at;
  while (start > 0 && __ntui_input_is_word_unit(value.charCodeAt(start - 1))) start -= 1;
  while (end < value.length && __ntui_input_is_word_unit(value.charCodeAt(end))) end += 1;
  // Clique fora de qualquer palavra (num espaco): seleciona o trecho de
  // separadores, como o navegador faz — nao colapsa em nada.
  if (start === end) {
    // A break is not part of them: a word is chosen inside its paragraph.
    while (start > 0 && value.charCodeAt(start - 1) !== 10 && !__ntui_input_is_word_unit(value.charCodeAt(start - 1))) start -= 1;
    while (end < value.length && value.charCodeAt(end) !== 10 && !__ntui_input_is_word_unit(value.charCodeAt(end))) end += 1;
  }
  ntuiInputSetSelection(start, end);
}

export function ntuiInputSelectAll(): void {
  if (__ntui_input_focus_key.length === 0) return;
  ntuiInputSetSelection(0, ntuiInputGetValue(__ntui_input_focus_key).length);
}

// Granularidade do movimento pedida pelos modificadores.
const __NTUI_INPUT_GRANULARITY_CHAR = 0;
const __NTUI_INPUT_GRANULARITY_WORD_END = 1;
const __NTUI_INPUT_GRANULARITY_WORD_START = 2;
const __NTUI_INPUT_GRANULARITY_LINE = 3;

function __ntui_input_granularity(modifiers: number): number {
  // META (Cmd) manda em cima de tudo: no macOS Cmd+Seta vai para o extremo da
  // linha, nao para a palavra.
  if ((modifiers & NTUI_INPUT_MOD_META) !== 0) return __NTUI_INPUT_GRANULARITY_LINE;
  if ((modifiers & NTUI_INPUT_MOD_ALT) !== 0) return __NTUI_INPUT_GRANULARITY_WORD_END;
  if ((modifiers & NTUI_INPUT_MOD_CTRL) !== 0) return __NTUI_INPUT_GRANULARITY_WORD_START;
  return __NTUI_INPUT_GRANULARITY_CHAR;
}

function __ntui_input_target_left(value: string, caret: number, granularity: number): number {
  if (granularity === __NTUI_INPUT_GRANULARITY_LINE) return caret > 0 ? value.lastIndexOf("\n", caret - 1) + 1 : 0;
  if (granularity === __NTUI_INPUT_GRANULARITY_CHAR) return ntuiInputPrevBoundary(value, caret);
  // Para tras as duas convencoes coincidem: inicio da palavra anterior.
  return ntuiInputPrevWordBoundary(value, caret);
}

function __ntui_input_target_right(value: string, caret: number, granularity: number): number {
  if (granularity === __NTUI_INPUT_GRANULARITY_LINE) { const end = value.indexOf("\n", caret); return end < 0 ? value.length : end; }
  if (granularity === __NTUI_INPUT_GRANULARITY_CHAR) return ntuiInputNextBoundary(value, caret);
  if (granularity === __NTUI_INPUT_GRANULARITY_WORD_START) return ntuiInputNextWordStart(value, caret);
  return ntuiInputNextWordEnd(value, caret);
}

export function ntuiInputModelHandleKey(keyCode: number, modifiers: number): number {
  if (__ntui_input_focus_key.length === 0) return 0;
  const key = __ntui_input_focus_key;
  const current = ntuiInputGetValue(key);
  const caret = __ntui_input_clamp(__ntui_input_caret, current.length);
  // SHIFT estende a selecao; sem shift, mover o cursor a COLAPSA. E a unica
  // diferenca entre navegar e selecionar.
  const extending = (modifiers & NTUI_INPUT_MOD_SHIFT) !== 0;
  const granularity = __ntui_input_granularity(modifiers);

  if (keyCode === NTUI_INPUT_KEY_SELECT_ALL) {
    if (current.length === 0) return 0;
    __ntui_input_anchor = 0;
    __ntui_input_caret = current.length;
    __ntui_input_bump();
    return 1;
  }

  if (keyCode === NTUI_INPUT_KEY_BACKSPACE) {
    __ntui_input_begin_op(key, __NTUI_INPUT_OP_DELETE);
    // Com selecao, backspace apaga a SELECAO, nao um caractere.
    if (__ntui_input_delete_selection(key, current) !== 0) return 1;
    if (caret <= 0) return 0;
    // Com modificador, apaga ate a fronteira de PALAVRA (ou ate o inicio da
    // linha, com Cmd) — nao um caractere.
    const start = __ntui_input_target_left(current, caret, granularity);
    ntuiInputModelSetValue(key, __ntui_input_slice(current, 0, start) + __ntui_input_slice(current, caret, current.length));
    __ntui_input_caret = start;
    __ntui_input_anchor = start;
    __ntui_input_bump();
    return 1;
  }
  if (keyCode === NTUI_INPUT_KEY_DELETE) {
    __ntui_input_begin_op(key, __NTUI_INPUT_OP_DELETE);
    if (__ntui_input_delete_selection(key, current) !== 0) return 1;
    if (caret >= current.length) return 0;
    const end = __ntui_input_target_right(current, caret, granularity);
    ntuiInputModelSetValue(key, __ntui_input_slice(current, 0, caret) + __ntui_input_slice(current, end, current.length));
    __ntui_input_caret = caret;
    __ntui_input_anchor = caret;
    __ntui_input_bump();
    return 1;
  }

  if (keyCode === NTUI_INPUT_KEY_LEFT) {
    // Sem shift e com selecao, a seta COLAPSA para a borda esquerda em vez de
    // andar um caractere — o comportamento de qualquer campo de texto.
    // Com modificador a seta NAO colapsa a selecao: Shift+Option+Seta continua
    // estendendo por palavra, e Option+Seta sem shift move por palavra a partir
    // do cursor.
    if (!extending && ntuiInputHasSelection() && granularity === __NTUI_INPUT_GRANULARITY_CHAR) {
      __ntui_input_caret = ntuiInputSelectionStart();
      __ntui_input_anchor = __ntui_input_caret;
      __ntui_input_bump();
      return 1;
    }
    if (caret <= 0) return 0;
    __ntui_input_caret = __ntui_input_target_left(current, caret, granularity);
    if (!extending) __ntui_input_anchor = __ntui_input_caret;
    __ntui_input_bump();
    return 1;
  }
  if (keyCode === NTUI_INPUT_KEY_RIGHT) {
    if (!extending && ntuiInputHasSelection() && granularity === __NTUI_INPUT_GRANULARITY_CHAR) {
      __ntui_input_caret = ntuiInputSelectionEnd();
      __ntui_input_anchor = __ntui_input_caret;
      __ntui_input_bump();
      return 1;
    }
    if (caret >= current.length) return 0;
    __ntui_input_caret = __ntui_input_target_right(current, caret, granularity);
    if (!extending) __ntui_input_anchor = __ntui_input_caret;
    __ntui_input_bump();
    return 1;
  }
  if (keyCode === NTUI_INPUT_KEY_HOME) {
    if (caret === 0 && !ntuiInputHasSelection()) return 0;
    __ntui_input_caret = 0;
    if (!extending) __ntui_input_anchor = 0;
    __ntui_input_bump();
    return 1;
  }
  if (keyCode === NTUI_INPUT_KEY_END) {
    if (caret === current.length && !ntuiInputHasSelection()) return 0;
    __ntui_input_caret = current.length;
    if (!extending) __ntui_input_anchor = current.length;
    __ntui_input_bump();
    return 1;
  }
  if (keyCode === NTUI_INPUT_KEY_ESCAPE) {
    ntuiInputModelBlur();
    return 1;
  }
  return 0;
}

// ---------------------------------------------------------------------------
// AREA DE TRANSFERENCIA.
//
// O modelo entrega o TEXTO; quem fala com a area de transferencia do sistema e o
// host (NSPasteboard no macOS, ClipboardManager no Android). Manter o modelo fora
// disso e o que deixa a mesma semantica valer nas tres plataformas.
//
// Campo de SENHA nao entrega o selecionado — e o que o navegador faz, e o motivo
// e obvio: copiar uma senha da tela nao pode ser um atalho de teclado.
// ---------------------------------------------------------------------------

export function ntuiInputSelectedText(): string {
  if (__ntui_input_focus_key.length === 0) return "";
  if (!ntuiInputHasSelection()) return "";
  const value = ntuiInputGetValue(__ntui_input_focus_key);
  return __ntui_input_slice(
    value,
    __ntui_input_clamp(ntuiInputSelectionStart(), value.length),
    __ntui_input_clamp(ntuiInputSelectionEnd(), value.length),
  );
}

export function ntuiInputModelCutSelection(): string {
  const text = ntuiInputSelectedText();
  if (text.length === 0) return "";
  const key = __ntui_input_focus_key;
  __ntui_input_push_undo(key);
  ntuiInputBreakUndoGroup();
  __ntui_input_delete_selection(key, ntuiInputGetValue(key));
  return text;
}

// ---------------------------------------------------------------------------
// DESFAZER E REFAZER.
//
// Um campo sem desfazer castiga o erro: apagar a palavra errada com
// Option+Backspace nao tem volta e a pessoa redigita tudo.
//
// O agrupamento e o do navegador: uma rajada de digitacao vira UM passo. Sem
// isso, desfazer voltaria uma letra por vez e seria inutil. Sem relogio aqui, o
// criterio e a MUDANCA DE OPERACAO — digitar seguido de digitar coalesce; digitar
// seguido de apagar, colar ou mover o cursor fecha o passo.
// ---------------------------------------------------------------------------

const __NTUI_INPUT_UNDO_LIMIT = 128;
const __NTUI_INPUT_OP_NONE = 0;
const __NTUI_INPUT_OP_INSERT = 1;
const __NTUI_INPUT_OP_DELETE = 2;
const __NTUI_INPUT_OP_OTHER = 3;

const __ntui_input_undo_keys: string[] = [];
const __ntui_input_undo_values: string[] = [];
const __ntui_input_undo_carets: number[] = [];
const __ntui_input_undo_anchors: number[] = [];

const __ntui_input_redo_keys: string[] = [];
const __ntui_input_redo_values: string[] = [];
const __ntui_input_redo_carets: number[] = [];
const __ntui_input_redo_anchors: number[] = [];

let __ntui_input_last_op = __NTUI_INPUT_OP_NONE;
let __ntui_input_last_op_key = "";

function __ntui_input_push_undo(key: string): void {
  if (key.length === 0) return;
  __ntui_input_undo_keys.push(key);
  __ntui_input_undo_values.push(ntuiInputGetValue(key));
  __ntui_input_undo_carets.push(__ntui_input_caret);
  __ntui_input_undo_anchors.push(__ntui_input_anchor);
  if (__ntui_input_undo_keys.length > __NTUI_INPUT_UNDO_LIMIT) {
    __ntui_input_undo_keys.shift();
    __ntui_input_undo_values.shift();
    __ntui_input_undo_carets.shift();
    __ntui_input_undo_anchors.shift();
  }
  // Um passo novo INVALIDA o refazer: e o que todo editor faz, e sem isso refazer
  // reaplicaria um texto que nao existe mais.
  while (__ntui_input_redo_keys.length > 0) {
    __ntui_input_redo_keys.pop();
    __ntui_input_redo_values.pop();
    __ntui_input_redo_carets.pop();
    __ntui_input_redo_anchors.pop();
  }
}

// Abre um passo de desfazer SE a operacao mudou. Digitar em rajada nao abre um
// passo por letra.
function __ntui_input_begin_op(key: string, op: number): void {
  if (op === __ntui_input_last_op && key === __ntui_input_last_op_key && op !== __NTUI_INPUT_OP_OTHER) return;
  __ntui_input_push_undo(key);
  __ntui_input_last_op = op;
  __ntui_input_last_op_key = key;
}

// Quebra a rajada: chamado quando o cursor se move ou o foco muda, para a proxima
// digitacao virar um passo novo. E o que faz "digitei, movi o cursor, digitei"
// desfazer em dois passos e nao num so.
export function ntuiInputBreakUndoGroup(): void {
  __ntui_input_last_op = __NTUI_INPUT_OP_NONE;
  __ntui_input_last_op_key = "";
}

export function ntuiInputCanUndo(): boolean {
  return __ntui_input_undo_keys.length > 0;
}

export function ntuiInputCanRedo(): boolean {
  return __ntui_input_redo_keys.length > 0;
}

export function ntuiInputModelUndo(): number {
  const depth = __ntui_input_undo_keys.length;
  if (depth === 0) return 0;
  const key = __ntui_input_undo_keys[depth - 1] as string;
  // Guarda o estado ATUAL no refazer antes de voltar.
  __ntui_input_redo_keys.push(key);
  __ntui_input_redo_values.push(ntuiInputGetValue(key));
  __ntui_input_redo_carets.push(__ntui_input_caret);
  __ntui_input_redo_anchors.push(__ntui_input_anchor);
  const value = __ntui_input_undo_values[depth - 1] as string;
  const caret = __ntui_input_undo_carets[depth - 1] as number;
  const anchor = __ntui_input_undo_anchors[depth - 1] as number;
  __ntui_input_undo_keys.pop();
  __ntui_input_undo_values.pop();
  __ntui_input_undo_carets.pop();
  __ntui_input_undo_anchors.pop();
  __ntui_input_apply_snapshot(key, value, caret, anchor);
  return 1;
}

export function ntuiInputModelRedo(): number {
  const depth = __ntui_input_redo_keys.length;
  if (depth === 0) return 0;
  const key = __ntui_input_redo_keys[depth - 1] as string;
  __ntui_input_undo_keys.push(key);
  __ntui_input_undo_values.push(ntuiInputGetValue(key));
  __ntui_input_undo_carets.push(__ntui_input_caret);
  __ntui_input_undo_anchors.push(__ntui_input_anchor);
  const value = __ntui_input_redo_values[depth - 1] as string;
  const caret = __ntui_input_redo_carets[depth - 1] as number;
  const anchor = __ntui_input_redo_anchors[depth - 1] as number;
  __ntui_input_redo_keys.pop();
  __ntui_input_redo_values.pop();
  __ntui_input_redo_carets.pop();
  __ntui_input_redo_anchors.pop();
  __ntui_input_apply_snapshot(key, value, caret, anchor);
  return 1;
}

function __ntui_input_apply_snapshot(key: string, value: string, caret: number, anchor: number): void {
  const slot = __ntui_input_slot(key);
  if (slot < 0) return;
  __ntui_input_values[slot] = value;
  __ntui_input_revisions[slot] = (__ntui_input_revisions[slot] as number) + 1;
  if (key === __ntui_input_focus_key) {
    __ntui_input_caret = __ntui_input_clamp(caret, value.length);
    __ntui_input_anchor = __ntui_input_clamp(anchor, value.length);
  }
  __ntui_input_last_op = __NTUI_INPUT_OP_NONE;
  __ntui_input_last_op_key = "";
  __ntui_input_bump();
}

function __ntui_input_clear_history(): void {
  while (__ntui_input_undo_keys.length > 0) {
    __ntui_input_undo_keys.pop();
    __ntui_input_undo_values.pop();
    __ntui_input_undo_carets.pop();
    __ntui_input_undo_anchors.pop();
  }
  while (__ntui_input_redo_keys.length > 0) {
    __ntui_input_redo_keys.pop();
    __ntui_input_redo_values.pop();
    __ntui_input_redo_carets.pop();
    __ntui_input_redo_anchors.pop();
  }
  __ntui_input_last_op = __NTUI_INPUT_OP_NONE;
  __ntui_input_last_op_key = "";
}

// Usado pelos testes e pelo reset de rota: sem isto o estado de edicao vaza de
// uma cena para a proxima.
// O campo saiu da tela: o que a pessoa escreveu nele nao fica guardado.
export function ntuiInputModelForget(key: string): void {
  const slot = __ntui_input_slot(key);
  if (slot < 0 || key === __ntui_input_focus_key) return;
  __ntui_input_keys.splice(slot, 1);
  __ntui_input_values.splice(slot, 1);
  __ntui_input_revisions.splice(slot, 1);
  __ntui_input_clear_history();
}

export function ntuiInputModelReset(): void {
  __ntui_input_focus_key = "";
  __ntui_input_caret = 0;
  __ntui_input_anchor = 0;
  ntuiInputCompositionBegin();
  __ntui_input_marked = "";
  __ntui_input_marked_at = 0;
  __ntui_input_clear_scroll();
  __ntui_input_clear_history();
  while (__ntui_input_keys.length > 0) {
    __ntui_input_keys.pop();
    __ntui_input_values.pop();
    __ntui_input_revisions.pop();
  }
  __ntui_input_bump();
}

// ---------------------------------------------------------------------------
// ROLAGEM HORIZONTAL do campo.
//
// Um campo de texto nao cresce: quando o texto passa da largura, o campo ROLA
// para manter o cursor visivel. Sem isso o texto transborda por cima do que
// estiver ao lado e o cursor sai da caixa — a pessoa digita as cegas.
//
// O deslocamento e por CAMPO e vive entre quadros: rolar so quando o cursor sai
// da faixa visivel, e nao a cada tecla, e o que evita a tela tremendo.
// ---------------------------------------------------------------------------

const __ntui_input_scroll_keys: string[] = [];
const __ntui_input_scroll_values: number[] = [];

function __ntui_input_clear_scroll(): void {
  while (__ntui_input_scroll_keys.length > 0) {
    __ntui_input_scroll_keys.pop();
    __ntui_input_scroll_values.pop();
  }
}
