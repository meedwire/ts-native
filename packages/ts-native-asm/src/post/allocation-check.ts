/**
 * Confere uma alocação sem confiar nela: percorre a função já alocada sabendo só quem escreveu cada registrador e cada
 * posição, e exige que toda leitura encontre ali o valor que o builder pediu. É o verificador simbólico de Rideau & Leroy
 * (2010). Liga com `NTSC_ASM_ALLOC_CHECK=1`; os testes e o fuzz rodam com ele.
 */
import type { Operation } from "./register-allocation";

/** Uma operação como ficou: o que foi buscado antes, o lugar de cada virtual e o que foi guardado depois. */
export interface PlacedOperation {
  readonly operation: Operation;
  readonly line: string;
  readonly placeOf: ReadonlyMap<number, number>;
  readonly loads: readonly { readonly register: number; readonly slot: number }[];
  readonly stores: readonly { readonly register: number; readonly slot: number }[];
}

export interface PlacedBlock {
  readonly start: number;
  readonly end: number;
  readonly next: readonly number[];
}

/** Um lugar guarda o virtual do seu número, ou nada que se possa ler. */
const NOTHING = -1;
const REGISTERS = 32;
/** Máscaras depois dos registradores: os que têm um valor do emissor (escrito pelo corpo, ou recebido na entrada), e os
 *  que a alocação escreveu por cima de um deles. */
const OWN = REGISTERS, SPOILED = REGISTERS + 1, RECEIVED = REGISTERS + 2, SPOILED_RECEIVED = REGISTERS + 3, SLOTS = REGISTERS + 4;

export function checkAllocation(operations: readonly PlacedOperation[], blocks: readonly PlacedBlock[], slots: number, liveIn: number): void {
  if (blocks.length === 0) return;
  const states: (Int32Array | undefined)[] = blocks.map(() => undefined);
  const entry = new Int32Array(SLOTS + slots).fill(NOTHING);
  entry[OWN] = 0;
  entry[SPOILED] = 0;
  entry[RECEIVED] = liveIn;
  entry[SPOILED_RECEIVED] = 0;
  states[0] = entry;
  const pending = [0];
  const write = (state: Int32Array, register: number, value: number): void => {
    state[register] = value;
    state[SPOILED]! |= state[OWN]! & (1 << register);
    state[OWN]! &= ~(1 << register);
    state[SPOILED_RECEIVED]! |= state[RECEIVED]! & (1 << register);
    state[RECEIVED]! &= ~(1 << register);
  };
  /** Só na última volta, quando os estados pararam de mudar, uma leitura errada é um erro. */
  const through = (block: PlacedBlock, state: Int32Array, strict: boolean): void => {
    for (let index = block.start; index <= block.end; index += 1) {
      const { operation, line, placeOf, loads, stores } = operations[index]!;
      for (const { register, slot } of loads) write(state, register, state[SLOTS + slot]!);
      if (strict) {
        for (const virtual of operation.virtualUses) {
          const register = placeOf.get(virtual)!;
          if (state[register] !== virtual) throw new Error(`[ts-native-asm] allocation: x${register} has ${state[register] === NOTHING ? "nothing" : `x${state[register]}`}, not x${virtual}, at "${line.trim()}"`);
        }
        const lost = (operation.uses & state[SPOILED]!) | (operation.uses & ~(operation.implicit ?? 0) & state[SPOILED_RECEIVED]!);
        if (lost !== 0) throw new Error(`[ts-native-asm] allocation: x${31 - Math.clz32(lost)} of the emitter was overwritten before "${line.trim()}"`);
      }
      const written = operation.clobbers | operation.defs;
      for (let register = 0; register < REGISTERS; register += 1) if ((written & (1 << register)) !== 0) state[register] = NOTHING;
      state[SPOILED]! &= ~written;
      state[SPOILED_RECEIVED]! &= ~written;
      state[RECEIVED]! &= ~written;
      state[OWN] = (state[OWN]! & ~operation.clobbers) | operation.defs;
      for (const virtual of operation.virtualDefs) {
        for (let place = 0; place < state.length; place += 1) if ((place < OWN || place >= SLOTS) && state[place] === virtual) state[place] = NOTHING;
        write(state, placeOf.get(virtual)!, virtual);
      }
      for (const { register, slot } of stores) state[SLOTS + slot] = state[register]!;
    }
  };
  while (pending.length > 0) {
    const index = pending.pop()!, block = blocks[index]!, state = states[index]!.slice();
    through(block, state, false);
    for (const next of block.next) {
      const known = states[next];
      if (known === undefined) {
        states[next] = state.slice();
        pending.push(next);
        continue;
      }
      let changed = false;
      for (let place = 0; place < known.length; place += 1) {
        const both = place >= OWN && place < SLOTS ? known[place]! | state[place]! : known[place] === state[place] ? known[place]! : NOTHING;
        if (both === known[place]) continue;
        known[place] = both;
        changed = true;
      }
      if (changed) pending.push(next);
    }
  }
  blocks.forEach((block, index) => {
    const state = states[index];
    if (state !== undefined) through(block, state.slice(), true);
  });
}
