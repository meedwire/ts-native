/**
 * `for...of` over a typed array, or over a value of more than one kind (`Set<T> | T[]`, `string | string[]`): one indexed loop that asks the
 * value at each turn, so it sees what its body changes. A loop over one kind of the others has its own form in `lower.ts`.
 */
import type { IRIdentifier, IRNode, SourceLoc, TopLevelStmt } from "../ir/nodes.ts";
import { NATIVE_TS_MAP_INTRINSICS, NATIVE_TS_SET_INTRINSICS, NATIVE_TEXT_POINTS } from "../features/ts/catalog.ts";

/** What the value may be when the loop runs. */
export interface LoopKinds {
  readonly map: boolean;
  readonly set: boolean;
  readonly text: boolean;
  /** The suffix of the element functions of its typed array, or null when it may not be one. */
  readonly typed: string | null;
  /** It may be an array, or anything else that is read by index. */
  readonly list: boolean;
}

export function liveLoop(params: { kinds: LoopKinds; value: IRNode; variable: string; body: TopLevelStmt[]; id: number; loc: SourceLoc | undefined }): TopLevelStmt {
  const { kinds, variable, loc } = params, held = `__ntsc_live_value_${params.id}`, walk = `__ntsc_live_walk_${params.id}`, at = `__ntsc_live_at_${params.id}`;
  const read = (name: string): IRIdentifier => ({ kind: "Identifier", name, loc });
  const call = (name: string, ...args: IRNode[]): IRNode => ({ kind: "Call", callee: read(name), args, loc });
  const choose = (condition: IRNode, consequent: IRNode, alternate: IRNode): IRNode => ({ kind: "Conditional", condition, consequent, alternate, loc });

  let start = kinds.text ? call(NATIVE_TEXT_POINTS, read(held)) : read(held);
  let more: IRNode = { kind: "Binary", op: "lt", left: read(at), right: { kind: "MemberAccess", object: read(walk), property: "length", computed: false, loc }, loc };
  let take: IRNode = { kind: "MemberAccess", object: read(walk), property: read(at), computed: true, loc };
  if (kinds.typed !== null) {
    const mixed = kinds.list || kinds.text;
    more = mixed ? choose(call("__ntsc_typed_is", read(walk)), call("__ntsc_typed_more", read(walk), read(at)), more) : call("__ntsc_typed_more", read(walk), read(at));
    const element = call("__ntsc_typed_get" + kinds.typed, read(walk), read(at));
    take = mixed ? choose(call("__ntsc_typed_is", read(walk)), element, take) : element;
  }
  if (kinds.set) {
    const names = NATIVE_TS_SET_INTRINSICS, walks = call(names.isIterator, read(walk));
    start = choose(call(names.isSet, read(held)), call(names.values, read(held)), start);
    more = choose(walks, call(names.iterMore, read(walk)), more);
    take = choose(walks, call(names.iterTake, read(walk)), take);
  }
  if (kinds.map) {
    const names = NATIVE_TS_MAP_INTRINSICS, walks = call(names.isIterator, read(walk));
    start = choose(call(names.isMap, read(held)), call(names.entries, read(held)), start);
    more = choose(walks, call(names.iterMore, read(walk)), more);
    take = choose(walks, call(names.iterTake, read(walk)), take);
  }
  const next: IRNode = { kind: "Assignment", op: "assign", target: read(at), value: { kind: "Binary", op: "add", left: read(at), right: { kind: "Literal", value: 1, loc }, loc }, loc };
  return {
    kind: "for",
    init: [{ kind: "decl", name: held, initializer: params.value }, { kind: "decl", name: walk, initializer: start }, { kind: "decl", name: at, initializer: { kind: "Literal", value: 0, loc } }],
    condition: more,
    update: null,
    body: [{ kind: "decl", name: variable, initializer: take }, { kind: "expr", ir: next }, ...params.body],
    loc,
  };
}
