// A component on the page that uses hooks: what each hook keeps, by the order in which they are called, and when its effects run. The page itself is
// of ts-native-ui: it says which component goes on, runs its body, and tells when it was laid out and shown (`box-tree/instances.ts` of the engine).
import { releaseOwnerScope, tellWatcher, type ComponentState, type OwnedRun, type OwnerScope, type UINode } from "@meedwire/ts-native-ui";
import { hostComponents, type ComponentHost } from "@meedwire/ts-native-ui-engine/box-tree/instances";
import { sameDeps, type DependencyList } from "./same.ts";

export abstract class Hook {
  abstract readonly name: string;
  // The one that the component calls after it.
  after: Hook | undefined = undefined;
}
export type EffectCallback = () => void | (() => void);
export class EffectHook extends Hook {
  readonly name: string;
  // Before the frame is drawn, or after it was shown.
  readonly early: boolean;
  deps: DependencyList | undefined = undefined;
  // What it runs next; nothing when it does not have to.
  create: EffectCallback | undefined = undefined;
  cleanup: (() => void) | undefined = undefined;
  asked = false;
  constructor(name: string, early: boolean) { super(); this.name = name; this.early = early; }
}
interface AskedEffect { hook: EffectHook; create: EffectCallback; deps: DependencyList | undefined }

const MOST_RUNS = 25, MOST_UPDATES = 50;

// What stays from one run to the next. There is one for each component on the page: what is only of a run is below, once for the program.
export class Instance implements ComponentState {
  waiting = false;
  same = false;
  watcher = -1;
  // Its first run ended: from then on the hooks are those.
  known = false;
  ended = false;
  scheduled = false;
  first: Hook | undefined = undefined;
  readonly outer: Instance | undefined;
  readonly depth: number;
  // How many values the contexts it read had.
  turns = 0;
  // Of a boundary: takes what is thrown inside it.
  catches: ((error: unknown) => void) | undefined = undefined;
  constructor(outer: Instance | undefined) {
    this.outer = outer;
    this.depth = outer === undefined ? 0 : outer.depth + 1;
  }
  schedule(): void {
    if (this.ended) return;
    this.scheduled = true;
    if (running === this) { again = true; return; }
    page.updates += 1;
    tellWatcher(this.watcher);
  }
  end(): void {
    this.ended = true;
    page.left.push(this);
    page.waits = true;
  }
  isInside(other: Instance): boolean {
    let at: Instance | undefined = this;
    while (at !== undefined && at.depth > other.depth) at = at.outer;
    return at === other;
  }
}

// The component whose body runs now.
let running: Instance | undefined = undefined, runningScope: OwnerScope | undefined = undefined, runningOuter: Instance | undefined = undefined;
// Of its run: the hook that was called last; something is not as in the last run; it has to run once more; the effects it asked for; the providers it read,
// once each, and how many values they had.
let last: Hook | undefined = undefined, moved = false, again = false, turnsRead = 0;
const asks: AskedEffect[] = [], providers: Hook[] = [];
export function markMoved(): void { moved = true; }
export function readsProvider(provider: Hook, turn: number): void {
  if (providers.includes(provider)) return;
  providers.push(provider);
  turnsRead += turn;
}
export function instanceNow(name: string): Instance {
  if (runningScope === undefined) throw new Error(`Invalid hook call: ${name} runs only in the body of a component, or of a hook that one calls, and not in what is inside a drawing (<svg>)`);
  let instance = running;
  if (instance === undefined) {
    instance = new Instance(runningOuter);
    running = instance;
    runningScope.state = instance;
  }
  return instance;
}
// The one that this call had in the last run; none in the first. What goes wrong is apart: this runs for each hook of each component that runs.
export function nextHook(name: string): Hook | undefined {
  const hook = last !== undefined ? last.after : running === undefined ? undefined : running.first;
  if (hook === undefined) { checkFirst(name); return undefined; }
  if (hook.name !== name) throw outOfOrder(name, hook);
  last = hook;
  return hook;
}
function checkFirst(name: string): void {
  if (instanceNow(name).known) throw new Error(`Rendered more hooks than during the previous render: ${name} is new. A hook cannot be in an if, in a loop or after a return`);
}
function outOfOrder(name: string, hook: Hook): Error { return new Error(`The order of the hooks changed: ${name} is where ${hook.name} was. A hook cannot be in an if, in a loop or after a return`); }
// After `nextHook` gave none: the component is there.
export function addHook(hook: Hook): void {
  if (last !== undefined) last.after = hook; else if (running !== undefined) running.first = hook;
  last = hook;
}
export function useEffectHook(name: string, early: boolean, create: EffectCallback, deps: DependencyList | undefined): void {
  const old = nextHook(name);
  let hook: EffectHook;
  if (old instanceof EffectHook) {
    hook = old;
    if (sameDeps(hook.deps, deps)) return;
  } else {
    hook = new EffectHook(name, early);
    addHook(hook);
  }
  asks.push({ hook, create, deps });
}

class HookPage implements ComponentHost {
  waits = false;
  watches = false;
  // Those that left the page, until their effects end: first the early ones, then the others.
  left: Instance[] = [];
  gone: Instance[] = [];
  // Whose effects run when the frame was shown.
  late: Instance[] = [];
  updates = 0;
  nested = 0;
  failures: unknown[] = [];

  run(scope: OwnerScope, outer: ComponentState | undefined, given: boolean, body: () => OwnedRun<UINode>): OwnedRun<UINode> {
    const state = scope.state, around = outer instanceof Instance ? outer : undefined;
    let known = state instanceof Instance ? state : undefined, runs = 0;
    const due = known !== undefined && known.scheduled;
    try {
      for (;;) {
        running = known;
        runningScope = scope;
        runningOuter = around;
        begin(known);
        const run = body(), instance: Instance | undefined = running;
        if (instance === undefined) return run;
        if ((last === undefined ? instance.first : last.after) !== undefined) throw new Error("Rendered fewer hooks than expected: a component returned before all of its hooks, or a hook is in an if or in a loop");
        instance.known = true;
        if (again) {
          runs += 1;
          if (runs > MOST_RUNS) throw new Error("Too many re-renders: the body of a component sets a state every time it runs");
          releaseOwnerScope(scope);
          known = instance;
          continue;
        }
        // The cells are those of the providers when it reads no signal.
        instance.same = !given && due && !moved && turnsRead === instance.turns && run.cells.length === providers.length;
        instance.turns = turnsRead;
        if (!instance.same) this.ask(instance);
        return run;
      }
    } catch (error) {
      const boundary = boundaryOf(around);
      if (boundary === undefined) throw error;
      releaseOwnerScope(scope);
      boundary(error);
      return { value: "", cells: [] };
    } finally {
      running = undefined;
      last = undefined;
      runningScope = undefined;
      runningOuter = undefined;
    }
  }
  private ask(instance: Instance): void {
    if (asks.length === 0) return;
    for (const { hook, create, deps } of asks) { hook.create = create; hook.deps = deps; hook.asked = true; }
    asks.length = 0;
    instance.waiting = true;
    this.waits = true;
  }
  laidOut(states: ComponentState[]): void {
    const left = this.left, order = insideFirst(states), before = this.updates;
    this.waits = false;
    this.left = [];
    for (const instance of left) { this.cleanAll(instance, true); this.gone.push(instance); }
    for (const instance of order) this.clean(instance, true);
    if (this.nested > MOST_UPDATES) {
      for (const instance of order) { instance.waiting = false; for (let hook = instance.first; hook !== undefined; hook = hook.after) if (hook instanceof EffectHook && hook.early) hook.asked = false; }
      this.nested = 0;
      throw new Error("Maximum update depth exceeded: a useLayoutEffect sets a state every time it runs");
    }
    for (const instance of order) { instance.waiting = false; this.start(instance, true); this.late.push(instance); }
    this.watches = this.late.length > 0 || this.gone.length > 0;
    // What they changed runs the bodies again now, and by then the other effects of this run have to be done.
    if (this.updates !== before) { this.nested += 1; if (this.watches) this.shown(); } else this.nested = 0;
    this.fail();
  }
  shown(): void {
    const gone = this.gone, late = this.late;
    this.watches = false;
    this.gone = [];
    this.late = [];
    for (const instance of gone) this.cleanAll(instance, false);
    for (const instance of late) this.clean(instance, false);
    for (const instance of late) this.start(instance, false);
    this.fail();
  }
  private cleanAll(instance: Instance, early: boolean): void {
    for (let hook = instance.first; hook !== undefined; hook = hook.after) if (hook instanceof EffectHook && hook.early === early) { hook.asked = false; this.finish(instance, hook); }
  }
  private clean(instance: Instance, early: boolean): void {
    for (let hook = instance.first; hook !== undefined; hook = hook.after) if (hook instanceof EffectHook && hook.early === early && hook.asked) this.finish(instance, hook);
  }
  private finish(instance: Instance, hook: EffectHook): void {
    const cleanup = hook.cleanup;
    hook.cleanup = undefined;
    if (cleanup !== undefined) this.attempt(instance, cleanup);
  }
  private start(instance: Instance, early: boolean): void {
    if (instance.ended) return;
    for (let hook = instance.first; hook !== undefined; hook = hook.after) {
      if (!(hook instanceof EffectHook) || hook.early !== early || !hook.asked) continue;
      const create = hook.create;
      hook.asked = false;
      hook.create = undefined;
      if (create !== undefined) this.attempt(instance, () => { const cleanup = create(); hook.cleanup = typeof cleanup === "function" ? cleanup : undefined; });
    }
  }
  // The others run even if one fails. The first error goes to the boundary around it, or to who shows the page.
  private attempt(instance: Instance, run: () => void): void {
    try { run(); } catch (error) {
      const boundary = boundaryOf(instance.outer);
      if (boundary === undefined) this.failures.push(error); else boundary(error);
    }
  }
  private fail(): void {
    const failures = this.failures;
    if (failures.length === 0) return;
    this.failures = [];
    throw failures[0];
  }
}
function begin(instance: Instance | undefined): void {
  last = undefined;
  moved = false;
  again = false;
  turnsRead = 0;
  asks.length = 0;
  providers.length = 0;
  if (instance !== undefined) instance.scheduled = false;
}
function boundaryOf(outer: Instance | undefined): ((error: unknown) => void) | undefined {
  for (let at = outer; at !== undefined; at = at.outer) if (at.catches !== undefined) return at.catches;
  return undefined;
}
// From the order of the page, where who is around comes first, to that of the effects, where who is inside does.
function insideFirst(states: ComponentState[]): Instance[] {
  const out: Instance[] = [], open: Instance[] = [];
  for (const state of states) {
    if (!(state instanceof Instance)) continue;
    let last = open[open.length - 1];
    while (last !== undefined && !state.isInside(last)) { out.push(last); open.pop(); last = open[open.length - 1]; }
    open.push(state);
  }
  while (open.length > 0) { const last = open.pop(); if (last !== undefined) out.push(last); }
  return out;
}
const page = new HookPage();
hostComponents(page);
