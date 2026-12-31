// See `./README.md` for maintenance contracts and parity rules.
/**
 * The functions of a program, and those of the runtime that were woven and that `pipeline/unreached-declarations.ts` took out. The emitter asks
 * whether one is there and writes other code without it, and calls some by a symbol that it makes: without this, needing one that was taken out
 * would change the program without a word, or only the linker would tell.
 */

/** Stops the compilation when `name` is a function of the runtime that was taken out. */
export function refuseCut(cut: ReadonlySet<string> | undefined): (name: string) => void {
  return (name) => {
    if (cut?.has(name) !== true || !/^_*ntsc_/.test(name)) return;
    throw new Error(`o compilador tirou \`${name}\` do programa por falta de uso e depois precisou dela. É um defeito dele, não do programa: avise, e enquanto isso compile com NTSC_KEEP_DEAD=1`);
  };
}

export class ProgramFunctions extends Set<string> {
  constructor(names: Iterable<string>, private readonly refuse: (name: string) => void) {
    super(names);
  }

  override has(name: string): boolean {
    if (super.has(name)) return true;
    this.refuse(name);
    return false;
  }
}
