/** Jumps that compare in place, without a register for the answer. 64-bit targets only. */

export type BranchCondition = "eq" | "ne" | "ult" | "ule" | "ugt" | "uge" | "lt" | "le" | "gt" | "ge";
export type BranchArch = "arm64" | "x86_64";

/** The condition codes of arm64 and of x86_64. */
const CODES: Record<BranchCondition, readonly [string, string]> = {
  eq: ["eq", "e"], ne: ["ne", "ne"],
  ult: ["lo", "b"], ule: ["ls", "be"], ugt: ["hi", "a"], uge: ["hs", "ae"],
  lt: ["lt", "l"], le: ["le", "le"], gt: ["gt", "g"], ge: ["ge", "ge"],
};
/** Each condition code of arm64 and its opposite, which holds exactly when the first does not (also after `fcmp`). */
const OPPOSITE = new Map([
  ["eq", "ne"], ["ne", "eq"], ["lo", "hs"], ["hs", "lo"], ["cc", "cs"], ["cs", "cc"], ["ls", "hi"], ["hi", "ls"],
  ["lt", "ge"], ["ge", "lt"], ["le", "gt"], ["gt", "le"], ["mi", "pl"], ["pl", "mi"], ["vs", "vc"], ["vc", "vs"],
]);

/** A conditional jump of arm64 reaches 1 MB: a function may be longer, so the far form is written and `foldFarBranches` shortens it. */
function jumpWhen(lines: string[], arch: BranchArch, condition: BranchCondition, label: string): void {
  const [arm64, x86] = CODES[condition];
  if (arch === "x86_64") { lines.push(`j${x86} ${label}`); return; }
  const past = `.L_near_${lines.length}`;
  lines.push(`b.${OPPOSITE.get(arm64)} ${past}`, `b ${label}`, `${past}:`);
}

/** `b` as a number is a word from 0 to 4095. */
export function emitJumpIfCompare(lines: string[], arch: BranchArch, a: string, b: string | number, condition: BranchCondition, label: string): void {
  if (typeof b === "number" && (b < 0 || b > 4095)) throw new Error(`[ts-native-asm] jumpIfCompare: ${b} is no immediate`);
  if (arch === "x86_64") lines.push(`cmpq ${typeof b === "number" ? `$${b}` : b}, ${a}`);
  else lines.push(`cmp ${a}, ${typeof b === "number" ? `#${b}` : b}`);
  jumpWhen(lines, arch, condition, label);
}

/** Jumps when any of `bits` is on in `value`, or when none is. */
export function emitJumpIfBits(lines: string[], arch: BranchArch, value: string, bits: 1 | 7, on: boolean, label: string): void {
  lines.push(arch === "x86_64" ? `testq $${bits}, ${value}` : `tst ${value}, #${bits}`);
  jumpWhen(lines, arch, on ? "ne" : "eq", label);
}

const SHORT = /^(?:b\.([a-z]{2}) (\S+)|(cbn?z) (\w+), (\S+))$/;
/** The same pairs for x86_64, whose conditional jumps reach the whole program. */
const X86_OPPOSITE = new Map(["e ne", "z nz", "b ae", "be a", "l ge", "le g", "s ns", "p np", "o no", "c nc"].flatMap((pair) => {
  const [a = "", b = ""] = pair.split(" ");
  return [[a, b], [b, a]] as const;
}));
/** The labels of the far form: only the jump written with each one goes to it. */
const OWN_LABEL = /^\.L_(?:near|jump_zero_skip)_\d+:$/;
/** Past this many lines a conditional jump may not reach the other end of the function. */
const NEAR = 200_000;

/**
 * `b.eq S; b L; S:` becomes `b.ne L; S:`, the same for `cbz`/`cbnz` and for x86_64, and a jump to the next line goes
 * away: `lines[from..]` is one function, already whole. A line that goes away is left empty: labels are named by the
 * number of lines.
 */
export function foldFarBranches(lines: string[], from: number, arch: BranchArch): void {
  const jumpTo = arch === "arm64" ? "b " : "jmp ";
  for (let i = from; i + 1 < lines.length; i++) if (lines[i]!.startsWith(jumpTo) && lines[i + 1] === `${lines[i]!.slice(jumpTo.length)}:`) lines[i] = "";
  if (arch === "x86_64") {
    for (let i = from; i + 2 < lines.length; i++) {
      const [op = "", past = ""] = lines[i]!.split(" "), opposite = op.startsWith("j") ? X86_OPPOSITE.get(op.slice(1)) : undefined;
      if (opposite === undefined || !lines[i + 1]!.startsWith("jmp ") || lines[i + 1]!.startsWith("jmp *") || lines[i + 2] !== `${past}:`) continue;
      lines[i] = `j${opposite} ${lines[i + 1]!.slice(4)}`;
      lines[i + 1] = "";
    }
    return;
  }
  if (lines.length - from > NEAR) return;
  for (let i = from; i + 2 < lines.length; i++) while (foldAt(lines, i));
}

function lineAfter(lines: readonly string[], index: number): number {
  let next = index + 1;
  while (lines[next] === "") next++;
  return next;
}

/** Folds the pair at `i`; true when its label went away too, for then the line may be half of another pair. */
function foldAt(lines: string[], i: number): boolean {
  const found = SHORT.exec(lines[i] ?? "");
  if (found === null) return false;
  const jumpAt = lineAfter(lines, i), jump = lines[jumpAt] ?? "";
  if (!jump.startsWith("b ")) return false;
  const pastAt = lineAfter(lines, jumpAt), past = lines[pastAt] ?? "";
  if (past !== `${found[2] ?? found[5]}:`) return false;
  const opposite = OPPOSITE.get(found[1] ?? "");
  if (opposite !== undefined) lines[i] = `b.${opposite} ${jump.slice(2)}`;
  else if (found[3] !== undefined) lines[i] = `${found[3] === "cbz" ? "cbnz" : "cbz"} ${found[4]}, ${jump.slice(2)}`;
  else return false;
  lines[jumpAt] = "";
  if (!OWN_LABEL.test(past)) return false;
  lines[pastAt] = "";
  return true;
}
