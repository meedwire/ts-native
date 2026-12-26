/**
 * Alocação de registradores por função (`leaveFrame()`).
 *
 * O builder entrega um registrador VIRTUAL novo a cada `temp()`/`allocVarReg()`: dois valores nunca disputam o mesmo
 * nome, por mais que o emissor segure ou solte fora de ordem. Aqui, com a função inteira em mãos, cada virtual recebe um
 * registrador físico ou uma posição no frame. É a varredura linear de Poletto & Sarkar (1999) com intervalos inteiros e
 * os registradores físicos já escritos pelo emissor como intervalos fixos (Wimmer & Franz, 2010).
 *
 * Nada aqui conhece uma arquitetura: `AllocationTarget` lê uma linha e escreve prólogo, carga e gravação.
 */

import { checkAllocation, type PlacedOperation } from "./allocation-check";

export type Flow = "next" | "jump" | "branch" | "return" | "trap";

/** O que uma linha faz. Físicos em máscara (bit = número do registrador); virtuais pelo número. */
export interface Operation {
  readonly uses: number;
  /** Dos lidos, os que só contam se o corpo os escreveu: uma chamada não diz quantos argumentos leva, e o que a função
   *  recebeu e não mexeu não é argumento dela. */
  readonly implicit?: number;
  readonly defs: number;
  /** Escritos com lixo (o que uma chamada destrói): o valor não serve a ninguém. */
  readonly clobbers: number;
  readonly virtualUses: readonly number[];
  readonly virtualDefs: readonly number[];
  readonly flow: Flow;
  readonly target: string | null;
  /** Cópia inteira de registrador; o destino e a origem gostariam do mesmo lugar. */
  readonly move: { readonly to: Place; readonly from: Place } | null;
  /** `to` pode apontar para DENTRO do objeto de `from` (o GC não retém um objeto por ponteiro interior). */
  readonly derives: readonly { readonly to: number; readonly from: number }[];
}

export type Place = { readonly virtual: number } | { readonly physical: number };
export type ParsedLine = { readonly label: string } | { readonly operation: Operation } | null;

export interface AllocationTarget {
  /** Registradores que a alocação pode dar, na ordem de preferência. */
  readonly allocatable: readonly number[];
  /** Os que a função devolve intactos: usar um custa salvar e restaurar. */
  readonly calleeSaved: number;
  /** Rascunho fora da alocação, usado quando está livre no ponto. */
  readonly scratch: readonly number[];
  /** Físicos com valor ao entrar no corpo (argumentos) e lidos ao sair dele (retorno). */
  readonly liveIn: number;
  readonly liveOut: number;
  parse(line: string): ParsedLine;
  /** Troca cada virtual da linha pelo físico. */
  rewrite(line: string, physical: (virtual: number) => number): string;
  isSelfMove(line: string): boolean;
  /** `slot` conta a partir de 0; `address` é um segundo rascunho, para posições longe da base. */
  loadSlot(register: number, frameBytes: number, slot: number): readonly string[];
  storeSlot(register: number, address: number | null, frameBytes: number, slot: number): readonly string[] | null;
  prologue(frameBytes: number, slots: number, saved: readonly number[]): readonly string[];
  epilogue(saved: readonly number[], frameBytes: number, slots: number): readonly string[];
}

export interface AllocationStats {
  functions: number;
  virtuals: number;
  spilled: number;
  millis: number;
}
export const allocationStats: AllocationStats = { functions: 0, virtuals: 0, spilled: 0, millis: 0 };

interface Block {
  readonly start: number;
  /** Última operação, inclusive. */
  end: number;
  readonly next: number[];
  leaves: boolean;
}

interface Interval {
  readonly virtual: number;
  start: number;
  end: number;
  weight: number;
  register: number;
  slot: number;
  readonly hints: Place[];
}

const UNASSIGNED = -1, UNSEEN = -1;
const FIRST_RESERVED = 3;

class Body {
  readonly operations: Operation[] = [];
  readonly lineOf: number[] = [];
  readonly blocks: Block[] = [];
  /** Para onde cada operação salta; um rótulo numérico (`1:`, `1f`, `1b`) tem um nome por aparição. */
  private readonly targets: (string | null)[] = [];
  private readonly blockOfLabel = new Map<string, number>();

  constructor(lines: readonly string[], target: AllocationTarget) {
    let open: Block | null = null;
    const labels: string[] = [];
    const seen = new Map<string, number>();
    const startBlock = (): Block => {
      const block: Block = { start: this.operations.length, end: this.operations.length - 1, next: [], leaves: false };
      for (const label of labels) this.blockOfLabel.set(label, this.blocks.length);
      labels.length = 0;
      this.blocks.push(block);
      return block;
    };
    for (let line = 0; line < lines.length; line += 1) {
      const parsed = target.parse(lines[line] ?? "");
      if (parsed === null) continue;
      if ("label" in parsed) {
        const { label } = parsed;
        if (/^\d+$/.test(label)) {
          const turn = (seen.get(label) ?? 0) + 1;
          seen.set(label, turn);
          labels.push(`${label}#${String(turn)}`);
        } else labels.push(label);
        open = null;
        continue;
      }
      if (open === null) open = startBlock();
      open.end = this.operations.length;
      this.operations.push(parsed.operation);
      this.lineOf.push(line);
      const local = parsed.operation.target === null ? null : /^(\d+)([fb])$/.exec(parsed.operation.target);
      this.targets.push(local === null ? parsed.operation.target : `${local[1]!}#${String((seen.get(local[1]!) ?? 0) + (local[2] === "f" ? 1 : 0))}`);
      if (parsed.operation.flow !== "next") open = null;
    }
    if (labels.length > 0) startBlock();
    this.link();
  }

  private link(): void {
    for (let index = 0; index < this.blocks.length; index += 1) {
      const block = this.blocks[index]!;
      const last = block.end >= block.start ? this.operations[block.end]! : null;
      const flow = last === null ? "next" : last.flow;
      if (flow === "jump" || flow === "branch") {
        const target = this.targets[block.end]!, to = target === null ? undefined : this.blockOfLabel.get(target);
        if (to === undefined) block.leaves = true;
        else block.next.push(to);
      }
      if (flow === "next" || flow === "branch") {
        if (index + 1 < this.blocks.length) block.next.push(index + 1);
        else block.leaves = true;
      }
      if (flow === "return") block.leaves = true;
    }
  }
}

/** Vivacidade dos virtuais que passam de um bloco para outro: um bit por virtual, por bloco. */
function liveAcrossBlocks(body: Body): { readonly liveIn: Uint32Array[]; readonly liveOut: Uint32Array[]; readonly shared: readonly number[] } {
  // Os virtuais de uma função são números seguidos: uma tabela por número no lugar de um mapa.
  let highest = 0;
  for (const operation of body.operations) {
    for (const virtual of operation.virtualUses) if (virtual > highest) highest = virtual;
    for (const virtual of operation.virtualDefs) if (virtual > highest) highest = virtual;
  }
  const home = new Int32Array(highest + 1).fill(UNSEEN), sharedIndex = new Int32Array(highest + 1).fill(UNSEEN);
  const shared: number[] = [];
  const visit = (virtual: number, block: number): void => {
    const first = home[virtual]!;
    if (first === UNSEEN) home[virtual] = block;
    else if (first !== block && sharedIndex[virtual] === UNSEEN) sharedIndex[virtual] = shared.push(virtual) - 1;
  };
  body.blocks.forEach((block, index) => {
    for (let i = block.start; i <= block.end; i += 1) {
      const operation = body.operations[i]!;
      for (const virtual of operation.virtualUses) visit(virtual, index);
      for (const virtual of operation.virtualDefs) visit(virtual, index);
    }
  });
  const words = (shared.length + 31) >> 5;
  const make = (): Uint32Array[] => body.blocks.map(() => new Uint32Array(words));
  const reads = make(), writes = make(), liveIn = make(), liveOut = make();
  if (words === 0) return { liveIn, liveOut, shared };
  body.blocks.forEach((block, index) => {
    const read = reads[index]!, written = writes[index]!;
    for (let i = block.start; i <= block.end; i += 1) {
      const operation = body.operations[i]!;
      for (const virtual of operation.virtualUses) {
        const bit = sharedIndex[virtual]!;
        if (bit !== UNSEEN && (written[bit >> 5]! & (1 << (bit & 31))) === 0) read[bit >> 5]! |= 1 << (bit & 31);
      }
      for (const virtual of operation.virtualDefs) {
        const bit = sharedIndex[virtual]!;
        if (bit !== UNSEEN) written[bit >> 5]! |= 1 << (bit & 31);
      }
    }
  });
  for (let changed = true; changed;) {
    changed = false;
    for (let index = body.blocks.length - 1; index >= 0; index -= 1) {
      const out = liveOut[index]!, into = liveIn[index]!, read = reads[index]!, written = writes[index]!;
      for (let word = 0; word < words; word += 1) {
        let bits = 0;
        for (const next of body.blocks[index]!.next) bits |= liveIn[next]![word]!;
        out[word] = bits;
        const live = (read[word]! | (bits & ~written[word]!)) >>> 0;
        if (live !== into[word]) {
          into[word] = live;
          changed = true;
        }
      }
    }
  }
  return { liveIn, liveOut, shared };
}

/**
 * Físicos ocupados em cada ponto. Cada operação tem dois pontos: `2i` (leitura) e `2i + 1` (escrita). Um registrador
 * está ocupado quando guarda um valor de verdade que ainda será lido, ou quando a operação o escreve.
 */
function occupiedRegisters(body: Body, target: AllocationTarget): Int32Array {
  const { operations, blocks } = body;
  const liveIn = new Int32Array(blocks.length), holdsIn = new Int32Array(blocks.length);
  const live = new Int32Array(operations.length * 2);
  // Lido por nome depois do ponto: é o que prende um registrador que só guarda o que a função recebeu.
  const named = new Int32Array(operations.length * 2), namedIn = new Int32Array(blocks.length);
  for (let changed = true; changed;) {
    changed = false;
    for (let index = blocks.length - 1; index >= 0; index -= 1) {
      const block = blocks[index]!;
      let now = block.leaves ? target.liveOut : 0, nowNamed = now;
      for (const next of block.next) {
        now |= liveIn[next]!;
        nowNamed |= namedIn[next]!;
      }
      for (let i = block.end; i >= block.start; i -= 1) {
        const operation = operations[i]!;
        live[2 * i + 1] = now;
        named[2 * i + 1] = nowNamed;
        now = operation.uses | (now & ~(operation.defs | operation.clobbers));
        nowNamed = (operation.uses & ~(operation.implicit ?? 0)) | (nowNamed & ~(operation.defs | operation.clobbers));
        live[2 * i] = now;
        named[2 * i] = nowNamed;
      }
      if (now !== liveIn[index] || nowNamed !== namedIn[index]) {
        liveIn[index] = now;
        namedIn[index] = nowNamed;
        changed = true;
      }
    }
  }
  const occupied = new Int32Array(operations.length * 2);
  const seen = new Uint8Array(blocks.length), receivedIn = new Int32Array(blocks.length);
  if (blocks.length > 0) {
    receivedIn[0] = target.liveIn;
    seen[0] = 1;
  }
  for (let changed = true; changed;) {
    changed = false;
    for (let index = 0; index < blocks.length; index += 1) {
      if (seen[index] === 0) continue;
      const block = blocks[index]!;
      let holds = holdsIn[index]!, received = receivedIn[index]!;
      for (let i = block.start; i <= block.end; i += 1) {
        const operation = operations[i]!;
        occupied[2 * i] = (live[2 * i]! & holds) | (named[2 * i]! & received);
        received &= ~(operation.clobbers | operation.defs);
        holds = (holds & ~operation.clobbers) | operation.defs;
        occupied[2 * i + 1] = (live[2 * i + 1]! & holds) | (named[2 * i + 1]! & received) | operation.defs | operation.clobbers;
      }
      for (const next of block.next) {
        const merged = holdsIn[next]! | holds, mergedReceived = receivedIn[next]! | received;
        if (seen[next] === 1 && merged === holdsIn[next] && mergedReceived === receivedIn[next]) continue;
        holdsIn[next] = merged;
        receivedIn[next] = mergedReceived;
        seen[next] = 1;
        changed = true;
      }
    }
  }
  return occupied;
}

/** OU das máscaras num trecho, por blocos de 64 pontos. */
class RangeUnion {
  private readonly coarse: Int32Array;
  constructor(private readonly masks: Int32Array) {
    this.coarse = new Int32Array((masks.length >> 6) + 1);
    for (let i = 0; i < masks.length; i += 1) this.coarse[i >> 6]! |= masks[i]!;
  }
  over(from: number, to: number): number {
    let mask = 0;
    let i = from;
    while (i <= to) {
      if ((i & 63) === 0 && i + 63 <= to) {
        mask |= this.coarse[i >> 6]!;
        i += 64;
      } else {
        mask |= this.masks[i]!;
        i += 1;
      }
    }
    return mask;
  }
}

/** Laço = salto para trás; cada nível multiplica o preço de ir à memória. */
function loopDepths(body: Body): Uint8Array {
  const depth = new Uint8Array(body.blocks.length);
  body.blocks.forEach((block, index) => {
    for (const next of block.next) if (next <= index) for (let i = next; i <= index; i += 1) if (depth[i]! < 6) depth[i]! += 1;
  });
  return depth;
}

function buildIntervals(body: Body): Interval[] {
  const of = new Map<number, Interval>();
  const at = (virtual: number, point: number): Interval => {
    let interval = of.get(virtual);
    if (interval === undefined) {
      interval = { virtual, start: point, end: point, weight: 0, register: UNASSIGNED, slot: UNASSIGNED, hints: [] };
      of.set(virtual, interval);
    }
    if (point < interval.start) interval.start = point;
    if (point > interval.end) interval.end = point;
    return interval;
  };
  const { liveIn, liveOut, shared } = liveAcrossBlocks(body);
  const depth = loopDepths(body);
  body.blocks.forEach((block, index) => {
    const price = 8 ** depth[index]!;
    for (let i = block.start; i <= block.end; i += 1) {
      const operation = body.operations[i]!;
      for (const virtual of operation.virtualUses) at(virtual, 2 * i).weight += price;
      for (const virtual of operation.virtualDefs) at(virtual, 2 * i + 1).weight += price;
      const move = operation.move;
      if (move === null) continue;
      if ("virtual" in move.to) of.get(move.to.virtual)!.hints.push(move.from);
      if ("virtual" in move.from) of.get(move.from.virtual)!.hints.push(move.to);
    }
    if (block.end < block.start) return;
    const into = liveIn[index]!, out = liveOut[index]!;
    for (let word = 0; word < into.length; word += 1) {
      for (let bits = into[word]!; bits !== 0; bits &= bits - 1) at(shared[word * 32 + 31 - Math.clz32(bits & -bits)]!, 2 * block.start);
      for (let bits = out[word]!; bits !== 0; bits &= bits - 1) at(shared[word * 32 + 31 - Math.clz32(bits & -bits)]!, 2 * block.end + 1);
    }
  });
  retainBases(body, of);
  return [...of.values()].sort((a, b) => a.start - b.start || a.virtual - b.virtual);
}

/** Enquanto um ponteiro para dentro de um objeto vive, o ponteiro do objeto vive junto: é ele que o GC enxerga. */
function retainBases(body: Body, intervals: ReadonlyMap<number, Interval>): void {
  const interior = new Set<number>(), inPlace = new Set<number>();
  for (const { derives } of body.operations) for (const { to, from } of derives) if (to === from) inPlace.add(to);
  const pairs: { readonly to: Interval; readonly from: Interval }[] = [];
  for (const operation of body.operations) {
    for (const { to, from } of operation.derives) {
      interior.add(to);
      pairs.push({ to: intervals.get(to)!, from: intervals.get(from)! });
    }
    const move = operation.move;
    // A copy that is moved further in place (`movq a, b; addq $40, b`) points into the object of the original.
    if (move !== null && "virtual" in move.to && "virtual" in move.from && (interior.has(move.from.virtual) || inPlace.has(move.to.virtual))) {
      interior.add(move.to.virtual);
      pairs.push({ to: intervals.get(move.to.virtual)!, from: intervals.get(move.from.virtual)! });
    }
  }
  for (let changed = true; changed;) {
    changed = false;
    for (const { to, from } of pairs) if (from.end < to.end) {
      from.end = to.end;
      changed = true;
    }
  }
}

interface Assignment {
  readonly intervals: readonly Interval[];
  readonly slots: number;
  readonly saved: number;
}

function assign(intervals: readonly Interval[], occupied: RangeUnion, target: AllocationTarget, allocatable: readonly number[]): Assignment {
  const of = new Map<number, Interval>();
  const holder: (Interval | null)[] = new Array<Interval | null>(32).fill(null);
  const slotFreeAt: number[] = [];
  let saved = 0;
  const spill = (interval: Interval): void => {
    interval.register = UNASSIGNED;
    let slot = slotFreeAt.findIndex((end) => end < interval.start);
    if (slot < 0) slot = slotFreeAt.push(0) - 1;
    slotFreeAt[slot] = interval.end;
    interval.slot = slot;
  };
  const density = (interval: Interval): number => interval.weight / (interval.end - interval.start + 1);
  for (const interval of intervals) {
    of.set(interval.virtual, interval);
    const blocked = occupied.over(interval.start, interval.end);
    let chosen = UNASSIGNED;
    const free = (register: number): boolean => {
      if ((blocked & (1 << register)) !== 0) return false;
      const current = holder[register]!;
      return current === null || current.end < interval.start;
    };
    for (const hint of interval.hints) {
      const wanted = "physical" in hint ? hint.physical : of.get(hint.virtual)?.register ?? UNASSIGNED;
      if (wanted === UNASSIGNED || !allocatable.includes(wanted) || !free(wanted)) continue;
      chosen = wanted;
      break;
    }
    if (chosen === UNASSIGNED) for (const register of allocatable) {
      if (!free(register)) continue;
      const fresh = ((target.calleeSaved & ~saved) & (1 << register)) !== 0;
      if (chosen === UNASSIGNED) chosen = register;
      if (!fresh) {
        chosen = register;
        break;
      }
    }
    if (chosen === UNASSIGNED) {
      let victim: Interval = interval;
      for (const register of allocatable) {
        const current = holder[register]!;
        if ((blocked & (1 << register)) === 0 && current !== null && density(current) < density(victim)) victim = current;
      }
      if (victim === interval) {
        spill(interval);
        continue;
      }
      chosen = victim.register;
      spill(victim);
    }
    interval.register = chosen;
    holder[chosen] = interval;
    saved |= target.calleeSaved & (1 << chosen);
  }
  return { intervals, slots: slotFreeAt.length, saved };
}

function registersIn(mask: number): number[] {
  const out: number[] = [];
  for (let register = 0; register < 32; register += 1) if ((mask & (1 << register)) !== 0) out.push(register);
  return out;
}

/** Registradores tomados pela alocação em cada ponto. */
function takenRegisters(assignment: Assignment, points: number): Int32Array {
  const taken = new Int32Array(points);
  for (const { register, start, end } of assignment.intervals) {
    if (register === UNASSIGNED) continue;
    for (let point = start; point <= end; point += 1) taken[point]! |= 1 << register;
  }
  return taken;
}

function rewriteBody(
  lines: readonly string[], body: Body, assignment: Assignment, occupied: Int32Array, target: AllocationTarget, frameBytes: number,
  placed: PlacedOperation[] | null,
): string[] | null {
  const of = new Map(assignment.intervals.map((interval) => [interval.virtual, interval]));
  const taken = assignment.slots > 0 ? takenRegisters(assignment, occupied.length) : null;
  const inRegister = (virtual: number): number => of.get(virtual)!.register;
  const out: string[] = [];
  let next = 0;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]!;
    if (body.lineOf[next] !== index) {
      out.push(line);
      continue;
    }
    const operation = body.operations[next]!;
    const at = 2 * next;
    next += 1;
    if (operation.virtualUses.length === 0 && operation.virtualDefs.length === 0) {
      placed?.push({ operation, line, placeOf: new Map(), loads: [], stores: [] });
      out.push(line);
      continue;
    }
    if (placed === null && assignment.slots === 0) {
      const text = target.rewrite(line, inRegister);
      out.push(target.isSelfMove(text) ? "" : text);
      continue;
    }
    const scratch = new Map<number, number>();
    const spilled = [...new Set([...operation.virtualUses, ...operation.virtualDefs])].filter((virtual) => of.get(virtual)!.slot !== UNASSIGNED);
    const after: string[] = [];
    if (spilled.length > 0) {
      const before = occupied[at]! | taken![at]!, behind = occupied[at + 1]! | taken![at + 1]! | operation.defs;
      let available = [...target.scratch, ...target.allocatable].filter((register) => (before & (1 << register)) === 0
        && ((target.calleeSaved & ~assignment.saved) & (1 << register)) === 0);
      for (const virtual of spilled) {
        // What is only read may use a register the operation writes.
        const written = operation.virtualDefs.includes(virtual);
        const register = available.find((one) => !written || (behind & (1 << one)) === 0);
        if (register === undefined) return null;
        available = available.filter((one) => one !== register);
        scratch.set(virtual, register);
        const { slot } = of.get(virtual)!;
        if (operation.virtualUses.includes(virtual)) out.push(...target.loadSlot(register, frameBytes, slot));
        if (operation.virtualDefs.includes(virtual)) {
          const store = target.storeSlot(register, available.find((one) => (behind & (1 << one)) === 0) ?? null, frameBytes, slot);
          if (store === null) return null;
          after.push(...store);
        }
      }
      if (after.length > 0 && operation.flow !== "next") return null;
    }
    const registerOf = (virtual: number): number => scratch.get(virtual) ?? of.get(virtual)!.register;
    if (placed !== null) {
      const through = (list: readonly number[]): { register: number; slot: number }[] =>
        spilled.filter((virtual) => list.includes(virtual)).map((virtual) => ({ register: scratch.get(virtual)!, slot: of.get(virtual)!.slot }));
      placed.push({
        operation, line, loads: through(operation.virtualUses), stores: through(operation.virtualDefs),
        placeOf: new Map([...operation.virtualUses, ...operation.virtualDefs].map((virtual) => [virtual, registerOf(virtual)])),
      });
    }
    const text = target.rewrite(line, registerOf);
    out.push(target.isSelfMove(text) ? "" : text, ...after);
  }
  return out;
}

/** Devolve a função inteira (prólogo, corpo, epílogo) com registradores físicos. */
export function allocateRegisters(lines: readonly string[], frameBytes: number, target: AllocationTarget): string[] {
  const started = performance.now();
  const body = new Body(lines, target);
  const occupied = occupiedRegisters(body, target);
  const union = new RangeUnion(occupied);
  // Um virtual sem lugar passa pela memória a cada uso, e isso pede rascunho: se em algum ponto não sobra nenhum, refaz
  // com alguns registradores guardados para esse fim.
  for (let reserved = 0; reserved <= FIRST_RESERVED * 2; reserved += FIRST_RESERVED) {
    const intervals = buildIntervals(body);
    const volatile = target.allocatable.filter((register) => (target.calleeSaved & (1 << register)) === 0);
    const kept = new Set(volatile.slice(0, reserved));
    const assignment = assign(intervals, union, target, target.allocatable.filter((register) => !kept.has(register)));
    const placed: PlacedOperation[] | null = process.env.NTSC_ASM_ALLOC_CHECK === "1" ? [] : null;
    const text = rewriteBody(lines, body, assignment, occupied, target, frameBytes, placed);
    if (text === null) continue;
    if (placed !== null) checkAllocation(placed, body.blocks, assignment.slots, target.liveIn);
    // The hand-written ones the body writes are given back too.
    const saved = registersIn(assignment.saved | (body.operations.reduce((mask, { defs }) => mask | defs, 0) & target.calleeSaved));
    allocationStats.functions += 1;
    allocationStats.virtuals += intervals.length;
    allocationStats.spilled += intervals.filter((interval) => interval.slot !== UNASSIGNED).length;
    allocationStats.millis += performance.now() - started;
    return [...target.prologue(frameBytes, assignment.slots, saved), ...text, ...target.epilogue(saved, frameBytes, assignment.slots)];
  }
  throw new Error("[ts-native-asm] register allocation found no scratch register for a spilled value");
}
