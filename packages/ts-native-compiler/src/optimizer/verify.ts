/**
 * MIR verifiers for optimizer fail-fast guarantees.
 */
import type {
  MIRBlock,
  MIRFunction,
  MIRInstruction,
  MIRProgram,
  MIRTerminator,
  MIRValue,
} from "./mir.ts";

function instructionUses(inst: MIRInstruction): MIRValue[] {
  switch (inst.kind) {
    case "const":
    case "param":
      return [];
    case "addImm":
      return [inst.input];
    case "cmp":
      return [inst.left, inst.right];
  }
}

function instructionDef(inst: MIRInstruction): MIRValue {
  return inst.out;
}

function termUses(term: MIRTerminator): MIRValue[] {
  if (term.kind === "branch") return [term.cond];
  return [];
}

function predecessors(fn: MIRFunction): Map<string, Set<string>> {
  const out = new Map<string, Set<string>>();
  for (const b of fn.blocks) out.set(b.id, new Set());
  for (const b of fn.blocks) {
    const t = b.terminator;
    if (t.kind === "jump") out.get(t.target)?.add(b.id);
    if (t.kind === "branch") {
      out.get(t.thenTarget)?.add(b.id);
      out.get(t.elseTarget)?.add(b.id);
    }
  }
  return out;
}

function computeDominators(fn: MIRFunction): Map<string, Set<string>> {
  const blocks = fn.blocks.map((b) => b.id);
  const preds = predecessors(fn);
  const all = new Set(blocks);
  const dom = new Map<string, Set<string>>();

  for (const id of blocks) {
    if (id === fn.entry) dom.set(id, new Set([id]));
    else dom.set(id, new Set(all));
  }

  let changed = true;
  while (changed) {
    changed = false;
    for (const id of blocks) {
      if (id === fn.entry) continue;
      const p = [...(preds.get(id) ?? new Set())];
      if (p.length === 0) continue;
      let next = new Set(dom.get(p[0]!) ?? []);
      for (let i = 1; i < p.length; i++) {
        const other = dom.get(p[i]!) ?? new Set<string>();
        next = new Set([...next].filter((v) => other.has(v)));
      }
      next.add(id);
      const cur = dom.get(id)!;
      const same = cur.size === next.size && [...cur].every((v) => next.has(v));
      if (!same) {
        dom.set(id, next);
        changed = true;
      }
    }
  }

  return dom;
}

function verifyCfgFunction(fn: MIRFunction): string[] {
  const errors: string[] = [];
  const ids = new Set<string>();
  for (const b of fn.blocks) {
    if (ids.has(b.id)) {
      errors.push(`[cfg] bloco duplicado: ${b.id} em ${fn.name}`);
    }
    ids.add(b.id);
  }
  if (!ids.has(fn.entry)) {
    errors.push(`[cfg] entry inexistente (${fn.entry}) em ${fn.name}`);
  }
  for (const b of fn.blocks) {
    const t = b.terminator;
    if (t.kind === "jump" && !ids.has(t.target)) {
      errors.push(`[cfg] jump para bloco inexistente (${t.target}) em ${fn.name}`);
    }
    if (t.kind === "branch") {
      if (!ids.has(t.thenTarget)) {
        errors.push(`[cfg] branch then inválido (${t.thenTarget}) em ${fn.name}`);
      }
      if (!ids.has(t.elseTarget)) {
        errors.push(`[cfg] branch else inválido (${t.elseTarget}) em ${fn.name}`);
      }
    }
  }
  return errors;
}

function verifySsaFunction(fn: MIRFunction): string[] {
  const errors: string[] = [];
  const defs = new Map<MIRValue, string>();
  const blockById = new Map(fn.blocks.map((b) => [b.id, b] as const));
  const preds = predecessors(fn);

  for (const b of fn.blocks) {
    for (const phi of b.phis) {
      if (defs.has(phi.out)) {
        errors.push(`[ssa] definição duplicada de ${phi.out} em ${fn.name}`);
      }
      defs.set(phi.out, b.id);
    }
    for (const inst of b.instructions) {
      const out = instructionDef(inst);
      if (defs.has(out)) {
        errors.push(`[ssa] definição duplicada de ${out} em ${fn.name}`);
      }
      defs.set(out, b.id);
    }
  }

  const dom = computeDominators(fn);
  for (const b of fn.blocks) {
    for (const phi of b.phis) {
      const expectedPreds = preds.get(b.id) ?? new Set<string>();
      const incomingPreds = new Set(phi.incomings.map((i) => i.block));
      for (const p of expectedPreds) {
        if (!incomingPreds.has(p)) {
          errors.push(`[ssa] phi ${phi.out} sem incoming de ${p} em ${fn.name}`);
        }
      }
      for (const incoming of phi.incomings) {
        const from = blockById.get(incoming.block);
        if (!from) {
          errors.push(`[ssa] phi ${phi.out} aponta pred inexistente ${incoming.block}`);
          continue;
        }
        if (!defs.has(incoming.value)) {
          errors.push(`[ssa] uso sem definição: ${incoming.value} em phi ${phi.out}`);
          continue;
        }
        const defBlock = defs.get(incoming.value)!;
        const fromDom = dom.get(from.id) ?? new Set<string>();
        if (!fromDom.has(defBlock) && defBlock !== from.id) {
          errors.push(
            `[ssa] def ${incoming.value} (${defBlock}) não domina incoming ${incoming.block} em ${fn.name}`,
          );
        }
      }
    }

    for (const inst of b.instructions) {
      for (const use of instructionUses(inst)) {
        if (!defs.has(use)) {
          errors.push(`[ssa] uso sem definição: ${use} em ${fn.name}`);
          continue;
        }
        const defBlock = defs.get(use)!;
        const bDom = dom.get(b.id) ?? new Set<string>();
        if (!bDom.has(defBlock) && defBlock !== b.id) {
          errors.push(
            `[ssa] def ${use} (${defBlock}) não domina uso em ${b.id} (${fn.name})`,
          );
        }
      }
    }

    for (const use of termUses(b.terminator)) {
      if (!defs.has(use)) {
        errors.push(`[ssa] uso sem definição em terminador: ${use} em ${fn.name}`);
        continue;
      }
      const defBlock = defs.get(use)!;
      const bDom = dom.get(b.id) ?? new Set<string>();
      if (!bDom.has(defBlock) && defBlock !== b.id) {
        errors.push(
          `[ssa] def ${use} (${defBlock}) não domina terminador em ${b.id} (${fn.name})`,
        );
      }
    }
  }

  return errors;
}

export function verifyMirProgram(program: MIRProgram): string[] {
  const errors: string[] = [];
  for (const fn of program.functions) {
    errors.push(...verifyCfgFunction(fn));
    errors.push(...verifySsaFunction(fn));
  }
  return errors;
}

