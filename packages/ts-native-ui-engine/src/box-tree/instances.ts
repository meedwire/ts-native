// Which component goes on when what holds it is written again, for a library that keeps something with each one: the one of the same function, at the
// same place and with the same key, as in React. `ts-native-ui-react` imports this; an app without it has none of it.
import { Map } from "native:map";
import {
  isComponentNode, isElement, isFragment, isSignal, newOwnerScope, nodeFromSignal, oneNode, ownsSomething, releaseOwnerScope, runOwned, sameComponent, unwatchSignals,
  type ComponentState, type OwnedRun, type OwnerScope, type UIComponentNode, type UIElement, type UINode, type UIPropChildren,
} from "@meedwire/ts-native-ui";
import type { SelectorNode } from "@meedwire/ts-native-ui-css";
import { Composer, earlyAround, nodeEnd, type NodeListener } from "./compose";
import { sameAround } from "./cascade";
import type { StyleBook, StyleKind } from "./styles";
import { Chains, componentOf, forgetId, makeTreesWith, P_COMPONENT, P_ELEMENT, P_LIST, P_PAGE, P_SIGNAL, Tree, type Place } from "./tree";

export interface ComponentHost {
  // Runs the body of a component. What is kept with it goes in `scope.state`; OUTER is that of the nearest component around it that has one.
  // GIVEN: who holds it ran and gave it these props; otherwise something it read changed.
  run(scope: OwnerScope, outer: ComponentState | undefined, given: boolean, body: () => OwnedRun<UINode>): OwnedRun<UINode>;
  // Some state is `waiting`.
  waits: boolean;
  // The page is laid out and not drawn yet: the states that wait, in the order of the page. What this changes goes in the same frame.
  laidOut(states: ComponentState[]): void;
  // It wants to know when the frame was shown.
  watches: boolean;
  shown(): void;
}
let hosted: ComponentHost | undefined = undefined;
// There is one for the whole program, given before the first page.
export function hostComponents(host: ComponentHost): void {
  if (hosted !== undefined && hosted !== host) throw new Error("[ts-native-ui] another library already keeps the state of the components");
  hosted = host;
  makeTreesWith((book, width, height) => new InstanceTree(book, width, height, host));
}
function runHosted(by: ComponentHost, node: UIComponentNode, scope: OwnerScope, outer: ComponentState | undefined, given: boolean): OwnedRun<UINode> {
  const body = (): UINode => oneNode(node.component(node.props));
  return by.run(scope, outer, given, () => runOwned(body, scope));
}

// A spot says where something is in what its component gave: the tags, the positions and the keys down to it. Below 2^53 when multiplied by 8191.
const SPOTS = 549755813881, TEXTS = 2147483647, PAGE_SEED = 1;
function inSpot(around: number, value: number): number { return (around * 8191 + value + 1) % SPOTS; }
function textSpot(around: number, text: string): number {
  let value = 7;
  for (let i = 0; i < text.length; i++) value = (value * 31 + text.charCodeAt(i)) % TEXTS;
  return inSpot(around, value * 2 + 1);
}
// The key takes the place of the position.
function spotOf(node: UINode, around: number, index: number): number {
  const key = isElement(node) || isComponentNode(node) || isFragment(node) ? node.key : undefined;
  return key === undefined || key === null ? inSpot(around, index * 2) : textSpot(around, String(key));
}
// The spots of what is in a node, one for each that `childrenOf` gives. What takes no place counts as a position.
function spotsOf(given: UIPropChildren, around: number): number[] {
  const out: number[] = [];
  if (Array.isArray(given)) addSpots(out, given, around); else addSpot(out, given, around, 0);
  return out;
}
function addSpots(out: number[], given: UIPropChildren[], around: number): void { for (let i = 0; i < given.length; i++) addSpot(out, given[i], around, i); }
function addSpot(out: number[], node: UIPropChildren, around: number, index: number): void {
  if (node === null || node === undefined || typeof node === "boolean") return;
  if (Array.isArray(node)) addSpots(out, node, inSpot(around, index * 2)); else out.push(spotOf(node, around, index));
}
// Where what a component gives begins: a fragment without a key there is as if it was not.
function startSpot(content: UINode, around: number): number {
  return isFragment(content) && (content.key === undefined || content.key === null) ? around : spotOf(content, around, 0);
}

// A component that ran before its place was reached, to count its elements.
interface EarlyInstance { node: UIComponentNode; run: OwnedRun<UINode>; scope: OwnerScope }
// What a component or a signal gives, for who only counts. SEED: of its place, that may still not be there.
interface EarlyContent { content: UINode; seed: number; state: ComponentState | undefined }
class InstanceComposer extends Composer {
  readonly tree: InstanceTree;
  constructor(tree: InstanceTree, book: StyleBook, listener: NodeListener) {
    super(book, listener);
    this.tree = tree;
  }
  override all(nodes: UINode[], given: UIPropChildren, tag: string, parent: number, kind: StyleKind, above: SelectorNode | undefined): boolean {
    const tree = this.tree, spots = tree.spotsIn(given, tag);
    let outside = false;
    for (let i = 0; i < nodes.length; i++) {
      tree.spot = spots[i] ?? 0;
      if (this.child(nodes[i]!, parent, kind, above)) outside = true;
    }
    return outside;
  }
  override elementsIn(e: UIElement): number { return this.tree.countIn(e); }
}
class InstanceTree extends Tree {
  readonly host: ComponentHost;
  // Where what is being written is, in what the component around it gave.
  spot = 0;
  // By the number of a place: where it is in what is around it, and what stands for it to those inside, the same while it goes on.
  spots: number[] = [];
  seeds: number[] = [];
  lastSeed = PAGE_SEED;
  // A number for each component without a place of its own.
  kinds = new Map<object, number>();
  early = new Map<number, EarlyInstance>();
  earlySeeds = new Map<number, number>();
  // The places that are being replaced, by where each one is.
  bySpot = new Chains<number>();
  // The one that `composeAgain` puts in another place.
  renewed: Place | undefined = undefined;
  constructor(book: StyleBook, width: number, height: number, host: ComponentHost) {
    super(book, width, height);
    this.host = host;
  }
  override newComposer(book: StyleBook, listener: NodeListener): Composer { return new InstanceComposer(this, book, listener); }
  override waitsLaidOut(): boolean { return this.host.waits; }
  override waitsShown(): boolean { return this.host.watches || this.host.waits; }
  override tellShown(): void { if (this.host.watches) this.host.shown(); }
  override tellLaidOut(): void {
    const states: ComponentState[] = [];
    for (const place of this.places) { const state = place.scope?.state; if (state !== undefined && state.waiting) states.push(state); }
    this.host.laidOut(states);
  }
  // Nobody shows another frame of this page: what leaves with it ends now.
  override unmount(): void {
    super.unmount();
    if (this.host.waits) this.host.laidOut([]);
    if (this.host.watches) this.host.shown();
  }
  override drop(place: Place): void {
    if (place.kept) return;
    super.drop(place);
    const scope = place.scope, state = scope?.state;
    if (scope !== undefined) scope.state = undefined;
    if (state !== undefined) { state.watcher = -1; state.end(); }
  }
  override runAgain(place: Place, component: UIComponentNode, scope: OwnerScope): OwnedRun<UINode> {
    const run = runHosted(this.host, component, scope, stateAround(place.outer), false), state = scope.state;
    if (state !== undefined) state.watcher = place.id;
    this.same = state !== undefined && state.same;
    return run;
  }

  // How many elements are in one, for the selectors that ask: what a component gives counts.
  spotsIn(given: UIPropChildren, tag: string): number[] { return spotsOf(given, tag === "" ? this.spot : textSpot(this.spot, tag)); }
  countIn(e: UIElement): number { return this.countAll(e.children, this.spotsIn(e.props.children, e.tagName), this.around(), stateAround(this.outer)); }
  private countAll(nodes: UINode[], spots: number[], around: number, outer: ComponentState | undefined): number {
    let n = 0;
    for (let i = 0; i < nodes.length; i++) n += this.count(nodes[i]!, spots[i] ?? 0, around, outer);
    return n;
  }
  private count(node: UINode, spot: number, around: number, outer: ComponentState | undefined): number {
    if (isElement(node)) return 1;
    if (isFragment(node)) return this.countAll(node.children, spotsOf(node.given, spot), around, outer);
    if (!isSignal(node) && !isComponentNode(node)) return 0;
    const { content, seed, state } = this.lookIn(node, spot, around, outer), component = componentOf(node);
    if (component !== undefined) earlyAround.push(component);
    const n = this.count(content, startSpot(content, 0), seed, state ?? outer);
    if (component !== undefined) earlyAround.pop();
    return n;
  }

  private set(place: Place, spot: number, seed: number): void {
    const id = place.id;
    while (this.spots.length <= id) { this.spots.push(0); this.seeds.push(0); }
    this.spots[id] = spot;
    this.seeds[id] = seed;
  }
  private spotAt(place: Place): number { return this.spots[place.id] ?? 0; }
  private seedAt(place: Place): number { return this.seeds[place.id] ?? 0; }
  private around(): number { return this.outer === undefined ? 0 : this.seedAt(this.outer); }
  // The seed of a new place, that whoever counted may have asked for.
  private newSeed(spot: number, around: number, early: boolean): number {
    const at = inSpot(around, spot), known = this.earlySeeds.size === 0 ? undefined : this.earlySeeds.get(at);
    if (known !== undefined) return known;
    this.lastSeed += 1;
    if (early) this.earlySeeds.set(at, this.lastSeed);
    return this.lastSeed;
  }
  // Where what is in a component without a place begins.
  private through(spot: number, component: object): number {
    let kind = this.kinds.get(component);
    if (kind === undefined) { kind = this.kinds.size; this.kinds.set(component, kind); }
    return inSpot(spot, kind);
  }
  private earlyOf(node: UIComponentNode, spot: number, around: number): EarlyInstance | undefined {
    const one = this.early.size === 0 ? undefined : this.early.get(inSpot(around, spot));
    return one === undefined || one.node !== node ? undefined : one;
  }
  // What ran early is in its place.
  override written(): void {
    super.written();
    if (this.earlySeeds.size > 0) this.earlySeeds.clear();
    if (this.early.size > 0) this.early.clear();
  }
  override sortPool(): void {
    const pool = this.pool;
    this.clearChains();
    this.sorted = pool;
    this.bySpot.open(pool.length);
    for (let i = pool.length - 1; i >= 0; i--) {
      const place = pool[i]!;
      if (place.kind !== P_ELEMENT && place.outer !== undefined) this.bySpot.add(inSpot(this.seedAt(place.outer), this.spotAt(place)), i);
    }
  }
  override clearChains(): void { super.clearChains(); this.bySpot.clear(); }
  override poolOf(old: Place[]): Place[] { return old; }
  override writeRow(row: UIComponentNode, key: string, _pool: Place[], all: Place[], parent: number, place: Place): boolean {
    this.spot = textSpot(0, key);
    return super.writeRow(row, key, all, all, parent, place);
  }
  override fill(place: Place, content: UINode, parent: number): boolean {
    this.spot = startSpot(content, 0);
    return super.fill(place, content, parent);
  }
  // The place of what is being replaced that is at the same spot of what goes on around it.
  private twin(kind: number, spot: number, around: number, component: UIComponentNode | undefined): Place | undefined {
    const at = this.twinAt(kind, spot, around, component);
    return at < 0 ? undefined : this.pool[at];
  }
  private twinAt(kind: number, spot: number, around: number, component: UIComponentNode | undefined): number {
    const pool = this.pool;
    if (pool.length === 0) return -1;
    if (this.sorted !== pool) this.sortPool();
    let at = this.bySpot.first.get(inSpot(around, spot)) ?? -1;
    while (at >= 0) {
      const place = pool[at]!;
      if (!place.kept && place.kind === kind && this.spotAt(place) === spot && place.outer !== undefined && this.seedAt(place.outer) === around && isSame(place, component)) return at;
      at = this.bySpot.next[at]!;
    }
    return -1;
  }
  override addPlace(kind: number, node: number, source: UINode, inside: StyleKind, above: SelectorNode | undefined): Place {
    const place = super.addPlace(kind, node, source, inside, above), renewed = this.renewed;
    if (kind === P_PAGE) this.set(place, 0, PAGE_SEED);
    else if (kind === P_SIGNAL || kind === P_LIST) {
      const spot = this.spot, around = this.around(), was = this.twin(kind, spot, around, undefined);
      this.set(place, spot, was === undefined ? this.newSeed(spot, around, false) : this.seedAt(was));
    } else if (kind === P_COMPONENT && renewed !== undefined) {
      this.renewed = undefined;
      this.set(place, this.spotAt(renewed), this.seedAt(renewed));
      const state = renewed.scope?.state;
      if (state !== undefined) state.watcher = place.id;
    }
    return place;
  }
  override composeAgain(old: Place, source: UIComponentNode, parent: number, kind: StyleKind, above: SelectorNode | undefined): boolean {
    this.renewed = old;
    return super.composeAgain(old, source, parent, kind, above);
  }
  override component(component: UIComponentNode, source: UINode, parent: number, kind: StyleKind, above: SelectorNode | undefined, always: boolean): boolean {
    const plain = this.composer.plain, spot = this.spot, around = this.around();
    const at = this.twinAt(P_COMPONENT, spot, around, component), was = at < 0 ? undefined : this.pool[at]!;
    if (was !== undefined && !was.changed && gives(was, component)) {
      const stays = this.resizing ? false : plain ? this.isWhole(at) : (was.inside === kind || sameAround(this.book.sheet, was.inside.node, kind.node)) && this.staysAlike(at, above);
      if (stays) return this.keep(at, source, parent, kind);
      if (!plain) return this.composeAgain(was, component, parent, kind, above);
    }
    const early = this.earlyOf(component, spot, around), scope = early !== undefined ? early.scope : was?.scope ?? this.spare;
    if (early === undefined && was?.scope !== undefined) releaseOwnerScope(scope);
    const run = early !== undefined ? early.run : runHosted(this.host, component, scope, stateAround(this.outer), true), owns = ownsSomething(scope);
    if (owns && scope === this.spare) this.spare = newOwnerScope();
    if (!always && !owns && was === undefined && run.cells.length === 0 && plain) {
      this.spot = startSpot(run.value, this.through(spot, component.component));
      return this.composer.child(run.value, parent, kind, above);
    }
    const place = this.addPlace(P_COMPONENT, nodeEnd(), source, kind, above);
    this.set(place, spot, was === undefined ? this.newSeed(spot, around, false) : this.seedAt(was));
    if (was !== undefined) {
      // What is kept goes to the new place.
      was.scope = undefined;
      unwatchSignals(was.cells, was.id);
      was.cells = [];
      was.kept = true;
      was.gone = true;
      forgetId(was.id);
    }
    if (owns) place.scope = scope;
    if (scope.state !== undefined) scope.state.watcher = place.id;
    this.watch(place, run);
    return this.fill(place, run.value, parent);
  }
  // What a component or a signal will give when its place is reached. A component runs now if it would then, and only once.
  private lookIn(node: UINode, spot: number, around: number, outer: ComponentState | undefined): EarlyContent {
    const component = componentOf(node), was = this.twin(component === undefined ? P_SIGNAL : P_COMPONENT, spot, around, component);
    const seed = was === undefined ? this.newSeed(spot, around, true) : this.seedAt(was);
    if (component === undefined) return { content: isSignal(node) ? nodeFromSignal(node) : node, seed, state: undefined };
    if (was !== undefined && !was.changed && gives(was, component)) return { content: was.content, seed, state: was.scope?.state };
    let early = this.earlyOf(component, spot, around);
    if (early === undefined) {
      const scope = was?.scope ?? newOwnerScope();
      if (was?.scope !== undefined) releaseOwnerScope(scope);
      early = { node: component, run: runHosted(this.host, component, scope, outer, true), scope };
      this.early.set(inSpot(around, spot), early);
    }
    return { content: early.run.value, seed, state: early.scope.state };
  }
}
// The component would give the same as this one gave.
function gives(place: Place, component: UIComponentNode): boolean { const known = componentOf(place.source); return known !== undefined && (known === component || sameComponent(known, component)); }
function isSame(place: Place, component: UIComponentNode | undefined): boolean {
  if (component === undefined) return true;
  const known = componentOf(place.source);
  return known !== undefined && known.component === component.component && keyText(known) === keyText(component);
}
function keyText(node: UIComponentNode): string | undefined { return node.key === undefined || node.key === null ? undefined : String(node.key); }
function stateAround(outer: Place | undefined): ComponentState | undefined {
  for (let place = outer; place !== undefined; place = place.outer) { const state = place.scope?.state; if (state !== undefined) return state; }
  return undefined;
}
