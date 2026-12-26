/**
 * Divide o `.s` gerado em N arquivos para o assembler rodar em paralelo.
 *
 * Montar o texto é o passo mais caro do build (no test-http-outgoing-finish: `.s` de
 * 32 MB, ~6 s de `clang -c` contra 3,2 s para gerar o `.s`). O assembler é
 * sequencial; partes independentes montam em paralelo e o linker junta os `.o`.
 *
 * O que muda entre um `.s` e N `.s`, e como cada caso é tratado:
 * - função sai inteira para uma parte; quem cai direto na função seguinte (último
 *   comando sem `ret`/`b`/`jmp`) fica na mesma parte que ela;
 * - referência entre partes só por forma que o linker reloca (`bl`/`b`/`call`/`jmp`,
 *   `adrp` + `@PAGEOFF`/`:lo12:`, `(%rip)`, `.quad`); qualquer outra (desvio
 *   condicional, `adr`, ...) junta as duas na mesma parte;
 * - rótulo local (`.L`/`L`) ou símbolo sem `.globl` que outra parte usa vira símbolo
 *   global oculto (`.private_extern` no Mach-O, `.hidden` no ELF): não entra na
 *   tabela de exportação de uma biblioteca;
 * - o texto de uma parte só depende das funções dela: a função vai para a parte que o nome dela
 *   escolhe, o rótulo que atravessa partes tem o nome do que ele guarda, e os outros são contados
 *   dentro da parte. Mexer numa função muda a parte dela, e o `.o` das outras se reaproveita;
 * - dado (`__data`, `__bss`, `.init_array`, ...) fica todo na parte 0, na ordem;
 *   seção de literal coalescível do Mach-O (`cstring_literals`, `Nbyte_literals`)
 *   vai para toda parte (o linker junta as cópias), com os rótulos locais intactos.
 *
 * Diretiva que este módulo não conhece devolve `null`: o chamador monta o arquivo
 * inteiro, como antes. Erra para o lado lento, nunca para um binário diferente.
 *
 * Com `keepFrom` (executável sem fonte C linkada), função que nada alcança a partir
 * dessas raízes e do dado sai do binário: nenhum `bl`, `adrp` ou `.quad` vivo cita o
 * rótulo dela. É runtime tecido e nunca chamado: 8% do .s do test-http-outgoing-finish,
 * 40-84% em fixtures de 0,5 a 7 MB. Vale com uma parte só (o link recebe um .s menor).
 * Sem nenhuma das raízes no arquivo, nada sai. Biblioteca (`--artifact=shared`) passa como raízes todo
 * `.globl` que não é função interna mangled (`__ntsc_fn_*`): o host procura por nome (dlsym) só o que é
 * público (`ntui_*`, `ntsc_*`, `Java_*`, `abi.c`, `main`, dados). `--keep-dead` desliga.
 */

import { createHash } from "node:crypto";

export type ParallelAssemblyFormat = "macho" | "elf";

export interface AssemblyPartition {
  /** Fonte de cada parte, na ordem; a parte 0 leva os dados. */
  parts: string[];
  /** Rótulos locais e símbolos promovidos a global oculto para atravessar partes. */
  promoted: number;
  /** Funções sem referência a partir de `keepFrom`, deixadas de fora. */
  dropped: { functions: number; bytes: number };
}

const KNOWN_DIRECTIVES = new Set([
  ".section", ".text", ".data", ".bss",
  ".globl", ".global", ".private_extern", ".hidden", ".weak_definition", ".weak_reference", ".weak",
  ".p2align", ".align", ".balign",
  ".quad", ".xword", ".8byte", ".long", ".word", ".4byte", ".short", ".hword", ".2byte", ".byte",
  ".asciz", ".ascii", ".string", ".space", ".zero", ".skip",
  ".build_version", ".macosx_version_min", ".ios_version_min", ".type", ".size",
]);
const SECTION_DIRECTIVES = new Set([".section", ".text", ".data", ".bss"]);
const FILE_LEVEL_DIRECTIVES = new Set([".build_version", ".macosx_version_min", ".ios_version_min"]);
const VISIBILITY_DIRECTIVES = new Set([".globl", ".global", ".private_extern", ".hidden", ".weak_definition", ".weak", ".type"]);
const ATTACHED_DIRECTIVES = new Set([...VISIBILITY_DIRECTIVES, ".p2align", ".align", ".balign"]);
const STRING_DIRECTIVES = new Set([".asciz", ".ascii", ".string"]);
const DATA_RELOC_DIRECTIVES = new Set([".quad", ".xword", ".8byte"]);
const TERMINATORS = new Set(["ret", "retq", "b", "br", "brk", "udf", "jmp", "jmpq", "ud2", "hlt"]);
const CROSS_PART_INSTRUCTIONS = new Set(["bl", "b", "adrp", "call", "callq", "jmp", "jmpq"]);
const CROSS_PART_OPERAND = /@PAGEOFF|@GOTPAGEOFF|:lo12:|:got_lo12:|\(%rip\)|@GOTPCREL/;
const SYMBOL_DIFFERENCE = /[\w.$]\s*-\s*[A-Za-z_.$]/;
const LABEL_LINE = /^\s*([A-Za-z_.$][\w.$]*):\s*$/;
const LABEL_WITH_CODE = /^[A-Za-z_.$][\w.$]*:/;
const IDENTIFIER = /[A-Za-z_.$][\w.$]*/g;
// Mach-O: todo símbolo começa com `_` (global) ou `L`/`.L` (local); registrador e mnemônico não.
const MACHO_SYMBOL = /(?<![\w.$])[_.L][\w.$]*/g;

type SegmentKind = "text" | "data" | "literal";

interface Segment {
  kind: SegmentKind;
  /** A diretiva de seção exatamente como estava no arquivo. */
  section: string;
  start: number;
  end: number;
  unit: number;
}

function isLocalLabel(name: string, format: ParallelAssemblyFormat): boolean {
  return name.startsWith(".L") || (format === "macho" && name.startsWith("L"));
}

function classifySection(directive: string, format: ParallelAssemblyFormat): SegmentKind {
  if (directive === ".text") return "text";
  if (directive === ".data" || directive === ".bss") return "data";
  const name = directive.replace(/^\.section\s+/, "");
  if (format === "macho") {
    if (/^__TEXT,__text\b/.test(name)) return "text";
    if (/,(cstring_literals|\d+byte_literals)\s*$/.test(name)) return "literal";
    return "data";
  }
  return /^\.text\b/.test(name) ? "text" : "data";
}

function head(trimmed: string): string {
  for (let i = 0; i < trimmed.length; i++) {
    const c = trimmed.charCodeAt(i);
    if (c === 32 || c === 9 || c === 44) return trimmed.slice(0, i);
  }
  return trimmed;
}

/** Índice do primeiro caractere que não é espaço/tab (ou o tamanho da linha, se vazia). */
function firstNonSpace(line: string): number {
  let p = 0;
  while (p < line.length) {
    const c = line.charCodeAt(p);
    if (c !== 32 && c !== 9 && c !== 13) break;
    p++;
  }
  return p;
}

/** Fim do primeiro token (mnemônico/diretiva) a partir de `from`. */
function headEnd(line: string, from: number): number {
  let q = from;
  while (q < line.length) {
    const c = line.charCodeAt(q);
    if (c === 32 || c === 9 || c === 44 || c === 13) break;
    q++;
  }
  return q;
}

/** Rótulo sozinho na linha (`nome:`), sem regex para a linha comum. */
function labelOf(line: string): string | undefined {
  let end = line.length - 1;
  while (end >= 0 && (line.charCodeAt(end) === 32 || line.charCodeAt(end) === 9 || line.charCodeAt(end) === 13)) end--;
  if (end < 0 || line.charCodeAt(end) !== 58) return undefined;
  return LABEL_LINE.exec(line)?.[1];
}

/** Último comando do trecho; `null` se o trecho termina num rótulo (cai no que vem depois). */
function lastInstruction(lines: readonly string[], start: number, end: number): string | null {
  for (let i = end - 1; i >= start; i--) {
    const line = lines[i]!;
    if (labelOf(line) !== undefined) return null;
    const t = line.trim();
    if (t === "" || t.startsWith(".")) continue;
    return t;
  }
  return null;
}

class UnionFind {
  private readonly parent: number[] = [];
  add(): number {
    this.parent.push(this.parent.length);
    return this.parent.length - 1;
  }
  find(x: number): number {
    while (this.parent[x] !== x) {
      this.parent[x] = this.parent[this.parent[x]!]!;
      x = this.parent[x]!;
    }
    return x;
  }
  union(a: number, b: number): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra !== rb) this.parent[rb] = ra;
  }
}

/** FNV-1a: um número para o nome, o mesmo em toda compilação. */
function spread(name: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) hash = Math.imul(hash ^ name.charCodeAt(i), 0x01000193);
  return hash >>> 0;
}

/**
 * O nome de um rótulo local fora da sua parte. O emissor numera os rótulos pelo programa inteiro, e um texto a mais numa tela mudaria todos
 * os seguintes. Aqui o rótulo de um dado se chama pelo que o dado guarda, e o de um texto pela função e pela ordem nela. Dois dados iguais
 * dão o mesmo nome: quem chama desempata.
 */
function stableNames(
  lines: readonly string[], segments: readonly Segment[], labelAt: readonly (string | undefined)[], labelSegment: ReadonlyMap<string, number>,
  format: ParallelAssemblyFormat, symbols: RegExp,
): (name: string) => string {
  const lineOf = new Map<string, number>();
  labelAt.forEach((name, line) => { if (name !== undefined) lineOf.set(name, line); });
  const known = new Map<string, string>(), ordered = new Set<number>();
  const nameText = (index: number): void => {
    const { start, end } = segments[index]!;
    let owner = "text", order = 0;
    for (let i = start; i < end; i++) {
      const name = labelAt[i];
      if (name === undefined) continue;
      if (isLocalLabel(name, format)) known.set(name, `${owner}_${order++}`);
      else { owner = name; order = 0; }
    }
  };
  const nameOf = (name: string): string => {
    const done = known.get(name);
    if (done !== undefined) return done;
    const index = labelSegment.get(name);
    if (index === undefined || !isLocalLabel(name, format)) return name;
    const segment = segments[index]!;
    if (segment.kind === "text") {
      if (!ordered.has(index)) { ordered.add(index); nameText(index); }
      return known.get(name) ?? name;
    }
    known.set(name, "self"); // um dado que cita a si mesmo
    const content = createHash("sha1");
    for (let i = lineOf.get(name)! + 1; i < segment.end && labelAt[i] === undefined; i++) {
      const line = lines[i]!, text = line.trimStart();
      content.update(STRING_DIRECTIVES.has(head(text)) ? text : text.replace(symbols, nameOf)).update("\n");
    }
    const own = `data_${content.digest("hex").slice(0, 16)}`;
    known.set(name, own);
    return own;
  };
  return nameOf;
}

export function partitionAssembly(
  source: string,
  options: { format: ParallelAssemblyFormat; parts: number; keepFrom?: readonly string[] },
): AssemblyPartition | null {
  const { format } = options;
  const partCount = Math.floor(options.parts);
  // Uma parte só vale quando há raízes: aí o ganho é tirar o que nada alcança.
  if (!(partCount >= 2) && !(partCount === 1 && options.keepFrom)) return null;
  const lines = source.split("\n");
  const skip = new Uint8Array(lines.length); // diretiva de seção ou de arquivo: reemitida à parte
  const labelAt: Array<string | undefined> = new Array(lines.length);

  // 1) Segmentos: corridas de seção; o texto ainda dividido por símbolo (função).
  const segments: Segment[] = [];
  const fileLevel: string[] = [];
  const labelSegment = new Map<string, number>();
  const units = new UnionFind();
  const BLOB = units.add();
  let section = "";
  let kind: SegmentKind | null = null;
  const open = (start: number): Segment => {
    const last = segments[segments.length - 1];
    if (last) last.end = start;
    const segment: Segment = { kind: kind!, section, start, end: lines.length, unit: kind === "text" ? units.add() : BLOB };
    segments.push(segment);
    return segment;
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    const p = firstNonSpace(line);
    if (p === line.length) continue;
    const labelName = labelOf(line);
    labelAt[i] = labelName;
    const isDirective = line.charCodeAt(p) === 46; // '.'
    if (labelName === undefined && isDirective) {
      const t = line.trim();
      const directive = head(t);
      if (!KNOWN_DIRECTIVES.has(directive)) return null;
      if (FILE_LEVEL_DIRECTIVES.has(directive)) {
        fileLevel.push(t);
        skip[i] = 1;
        continue;
      }
      if (SECTION_DIRECTIVES.has(directive)) {
        section = t;
        kind = classifySection(t, format);
        skip[i] = 1;
        open(i + 1);
        continue;
      }
    }
    if (kind === null) return null; // conteúdo antes de qualquer seção
    // Rótulo e comando na mesma linha: só olha a regex quando a linha tem ':'.
    if (labelName === undefined && !isDirective && line.indexOf(":", p) >= 0 && LABEL_WITH_CODE.test(line.slice(p))) return null;
    if (labelName !== undefined) {
      const name = labelName;
      if (kind === "text" && !isLocalLabel(name, format)) {
        // Função nova: leva junto as diretivas grudadas antes do rótulo.
        const current = segments[segments.length - 1]!;
        let s = i;
        while (s > current.start) {
          const prev = lines[s - 1]!.trim();
          if (prev === "" || !ATTACHED_DIRECTIVES.has(head(prev))) break;
          s--;
        }
        let hasContent = false;
        for (let j = current.start; j < s && !hasContent; j++) hasContent = lines[j]!.trim() !== "";
        if (hasContent) open(s);
      }
      labelSegment.set(name, segments.length - 1);
    }
  }

  // 2) Quem cai na função seguinte (último comando não é desvio incondicional) fica com ela.
  const edges: Array<Set<number>> = segments.map(() => new Set<number>());
  const textIndexes = segments.flatMap((segment, index) => (segment.kind === "text" ? [index] : []));
  for (let k = 0; k + 1 < textIndexes.length; k++) {
    const from = segments[textIndexes[k]!]!;
    const next = segments[textIndexes[k + 1]!]!;
    const last = lastInstruction(lines, from.start, from.end);
    if (last === null || !TERMINATORS.has(head(last))) {
      units.union(from.unit, next.unit);
      edges[textIndexes[k]!]!.add(textIndexes[k + 1]!);
    }
  }

  // 3) Referências: atravessar partes só por forma relocável; o resto junta as unidades.
  const crossRefs: Array<{ name: string; from: number }> = [];
  const symbols = format === "macho" ? MACHO_SYMBOL : IDENTIFIER;
  // Atalho do Mach-O: linha sem '_' nem 'L' não cita símbolo, desde que todo rótulo
  // definido tenha um dos dois (vale para o que o emissor gera; senão, varre tudo).
  let quickSkip = format === "macho";
  for (const name of labelSegment.keys()) {
    if (!name.includes("_") && !name.includes("L")) { quickSkip = false; break; }
  }
  const localRef = new Uint8Array(lines.length); // linha que cita rótulo local: candidata a rename
  const visibility = new Map<string, Array<{ line: number; text: string }>>();
  for (let si = 0; si < segments.length; si++) {
    const segment = segments[si]!;
    for (let i = segment.start; i < segment.end; i++) {
      if (skip[i]) continue;
      if (labelAt[i] !== undefined) continue;
      const line = lines[i]!;
      const p = firstNonSpace(line);
      if (p === line.length) continue;
      const q = headEnd(line, p);
      if (line.charCodeAt(p) === 46) {
        const h = line.slice(p, q);
        if (STRING_DIRECTIVES.has(h)) continue;
        if (VISIBILITY_DIRECTIVES.has(h)) {
          const t = line.trim();
          const symbol = head(t.slice(h.length).trim());
          const list = visibility.get(symbol) ?? [];
          list.push({ line: i, text: t });
          visibility.set(symbol, list);
          continue;
        }
      }
      // Mach-O: sem '_' nem 'L' depois do mnemônico não há símbolo nenhum na linha.
      if (quickSkip && line.indexOf("_", q) < 0 && line.indexOf("L", q) < 0) continue;
      let relocatable: boolean | undefined;
      symbols.lastIndex = q;
      let match: RegExpExecArray | null;
      while ((match = symbols.exec(line)) !== null) {
        const target = labelSegment.get(match[0]);
        if (target === undefined) continue;
        if (isLocalLabel(match[0], format)) localRef[i] = 1;
        if (target === si) continue;
        edges[si]!.add(target);
        const targetSegment = segments[target]!;
        if (targetSegment.kind === "literal") continue; // cada parte leva a sua cópia
        if (relocatable === undefined) {
          const t = line.trim();
          const h = line.slice(p, q);
          // Diferença de símbolos (`.quad a - b`) não reloca entre arquivos: junta as unidades.
          relocatable = (CROSS_PART_INSTRUCTIONS.has(h) || DATA_RELOC_DIRECTIVES.has(h) || CROSS_PART_OPERAND.test(t)) &&
            !SYMBOL_DIFFERENCE.test(t);
        }
        if (relocatable) crossRefs.push({ name: match[0], from: si });
        else units.union(segment.unit, targetSegment.unit);
      }
    }
  }

  // 3b) Alcance a partir das raízes (executável): dado, literal e quem as raízes citam.
  const live = new Uint8Array(segments.length).fill(1);
  const dropped = { functions: 0, bytes: 0 };
  // Sem nenhuma raiz definida no arquivo, não há como saber o que é vivo: nada sai.
  if (options.keepFrom && options.keepFrom.some((root) => labelSegment.has(root))) {
    live.fill(0);
    const stack: number[] = [];
    const mark = (index: number | undefined) => {
      if (index !== undefined && !live[index]) { live[index] = 1; stack.push(index); }
    };
    segments.forEach((segment, index) => { if (segment.kind !== "text") mark(index); });
    for (const root of options.keepFrom) mark(labelSegment.get(root));
    // Visibilidade declarada fora do trecho do símbolo: tirar o trecho deixaria um
    // `.globl` de símbolo indefinido. Esse trecho fica.
    for (const [symbol, entries] of visibility) {
      const index = labelSegment.get(symbol);
      if (index === undefined) continue;
      const segment = segments[index]!;
      if (entries.some((entry) => entry.line < segment.start || entry.line >= segment.end)) mark(index);
    }
    while (stack.length > 0) for (const next of edges[stack.pop()!]!) mark(next);
    for (let index = 0; index < segments.length; index++) {
      if (live[index]) continue;
      dropped.functions += 1;
      for (let i = segments[index]!.start; i < segments[index]!.end; i++) dropped.bytes += lines[i]!.length + 1;
    }
  }

  // 4) Grupos -> partes, pelo nome da primeira função do grupo; dados fixos na parte 0.
  const symbolOf = (segment: Segment): string => {
    for (let i = segment.start; i < segment.end; i++) {
      const name = labelAt[i];
      if (name !== undefined && !isLocalLabel(name, format)) return name;
    }
    return "";
  };
  const partOfGroup = new Map<number, number>([[units.find(BLOB), 0]]);
  for (const [index, segment] of segments.entries()) {
    if (segment.kind === "literal" || !live[index]) continue;
    const root = units.find(segment.unit);
    if (!partOfGroup.has(root)) partOfGroup.set(root, partCount === 1 ? 0 : 1 + spread(symbolOf(segment)) % (partCount - 1));
  }
  const partOf = (segment: Segment): number => partOfGroup.get(units.find(segment.unit)) ?? 0;
  const usedParts = new Set(segments.filter((segment, index) => segment.kind !== "literal" && live[index]).map(partOf));
  // Tudo num grupo só (ou uma parte pedida): só vale a pena se a remoção tirou algo.
  if (usedParts.size < 2 && dropped.functions === 0) return null;

  // 5) Promoções: o que é usado fora da parte onde nasce.
  const definedNames = new Set(labelSegment.keys());
  const promotedName = new Map<string, string>();
  const needsGlobal = new Set<string>();
  const alike = new Map<string, number>();
  const nameOf = stableNames(lines, segments, labelAt, labelSegment, format, symbols);
  for (const ref of crossRefs) {
    if (!live[ref.from]) continue;
    const target = segments[labelSegment.get(ref.name)!]!;
    if (partOf(target) === partOf(segments[ref.from]!)) continue;
    if (isLocalLabel(ref.name, format)) {
      if (promotedName.has(ref.name)) continue;
      const own = `__ntsc_split_${nameOf(ref.name)}`;
      let name = own, twin = alike.get(own) ?? 0;
      while (definedNames.has(name)) name = `${own}_${++twin}`;
      alike.set(own, twin);
      definedNames.add(name);
      promotedName.set(ref.name, name);
    } else if (!(visibility.get(ref.name) ?? []).some((entry) => /^\.(globl|global)\b/.test(entry.text))) {
      needsGlobal.add(ref.name);
    }
  }
  const hide = format === "macho" ? ".private_extern" : ".hidden";
  // O rótulo que não sai da parte é contado dentro dela. No Mach-O ele começa com `L`, que o assembler resolve e não põe na tabela.
  const counted = Array.from({ length: partCount }, () => new Map<string, string>());
  const localName = (part: number, name: string): string => {
    const known = promotedName.get(name) ?? counted[part]!.get(name);
    if (known !== undefined) return known;
    const home = labelSegment.get(name);
    if (home === undefined || segments[home]!.kind !== "text" || !isLocalLabel(name, format)) return name;
    const own = `${format === "macho" ? "L" : ".L"}b${counted[part]!.size}`;
    counted[part]!.set(name, own);
    return own;
  };

  // 6) Texto de cada parte, na ordem original dentro de cada uma.
  const out: string[][] = Array.from({ length: partCount }, () => [...fileLevel]);
  const currentSection = new Array<string>(partCount).fill("");
  const emit = (part: number, segment: Segment): void => {
    const target = out[part]!;
    if (currentSection[part] !== segment.section) {
      target.push(segment.section);
      currentSection[part] = segment.section;
    }
    for (let i = segment.start; i < segment.end; i++) {
      if (skip[i]) continue;
      const line = lines[i]!;
      const name = labelAt[i];
      if (name !== undefined) {
        const promoted = promotedName.get(name);
        if (promoted !== undefined) {
          target.push(`.globl ${promoted}`, `${hide} ${promoted}`, `${promoted}:`);
          continue;
        }
        if (needsGlobal.has(name)) target.push(`.globl ${name}`, `${hide} ${name}`);
        if (partCount > 1 && isLocalLabel(name, format)) {
          target.push(`${localName(part, name)}:`);
          continue;
        }
        // Visibilidade declarada fora deste trecho vale onde o símbolo nasce.
        for (const entry of visibility.get(name) ?? []) {
          if (entry.line < segment.start || entry.line >= segment.end) target.push(entry.text);
        }
      }
      target.push(localRef[i] && partCount > 1 ? line.replace(symbols, (name) => localName(part, name)) : line);
    }
  };
  for (const [index, segment] of segments.entries()) {
    if (!live[index]) continue;
    if (segment.kind === "literal") {
      for (let p = 0; p < partCount; p++) if (usedParts.has(p)) emit(p, segment);
      continue;
    }
    emit(partOf(segment), segment);
  }
  const parts = [...usedParts].sort((a, b) => a - b).map((p) => out[p]!.join("\n") + "\n");
  return { parts, promoted: promotedName.size + needsGlobal.size, dropped };
}
