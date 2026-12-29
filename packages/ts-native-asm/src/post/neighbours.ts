/**
 * Joins a line of arm64 with the next one, by their text alone: two stores or two loads of 64 bits side by side become
 * `stp`/`ldp`, and a load of what the line before wrote becomes a `mov`, or nothing. A label between them keeps both.
 */
const ACCESS = /^(st|ld)u?r (x\d+|xzr), \[(x\d+|sp)(?:, #(-?\d+))?\]$/;

interface Access { readonly store: boolean; readonly register: string; readonly base: string; readonly offset: number }

function accessOf(line: string): Access | undefined {
  if (!line.startsWith("st") && !line.startsWith("ld")) return undefined;
  const found = ACCESS.exec(line);
  return found === null ? undefined : { store: found[1] === "st", register: found[2] ?? "", base: found[3] ?? "", offset: Number(found[4] ?? 0) };
}

function pair(first: Access, second: Access): string | undefined {
  if (first.store !== second.store || first.base !== second.base || Math.abs(first.offset - second.offset) !== 8) return undefined;
  if (!first.store && (first.register === first.base || first.register === second.register)) return undefined;
  const [low, high] = first.offset < second.offset ? [first, second] : [second, first];
  if (low.offset < -512 || low.offset > 504 || low.offset % 8 !== 0) return undefined;
  return `${first.store ? "stp" : "ldp"} ${low.register}, ${high.register}, [${low.base}${low.offset === 0 ? "" : `, #${low.offset}`}]`;
}

/** The lines that go away are left empty: labels are named by the number of lines. */
export function joinNeighbours(lines: readonly string[]): string[] {
  const out = lines.slice();
  let before = -1, first: Access | undefined;
  for (let i = 0; i < out.length; i += 1) {
    const line = out[i] ?? "";
    if (line === "") continue;
    const second = accessOf(line);
    if (first !== undefined && second !== undefined) {
      if (first.store && !second.store && first.base === second.base && first.offset === second.offset) {
        const same = first.register === second.register;
        out[i] = same ? "" : `mov ${second.register}, ${first.register}`;
        if (!same) first = undefined;
        continue;
      }
      const both = pair(first, second);
      if (both !== undefined) {
        out[before] = both;
        out[i] = "";
        first = undefined;
        continue;
      }
    }
    before = i;
    first = second;
  }
  return out;
}
