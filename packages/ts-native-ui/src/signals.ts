// Signals, what is computed from them, and effects. Changing a signal queues who read it; the queue runs when the outermost
// transaction ends: first what is computed, from the nearest to the signals to the farthest, then effects, then subscribers.
// The page does not subscribe: it leaves its numbers in the signals it read, and takes the ones that changed at the next frame.

// What a signal holds, and who read it.
export interface SignalCell {
  value: unknown;
  // 0 for a plain signal; for a computed one, one more than the highest it reads.
  level: number;
  reactions: Reaction[];
  listeners: SignalListener[];
  // Numbers of the places of the page that show it.
  watchers: number[];
  // The run that already counts it among what it read.
  readBy: number;
}
export interface ValueCell<T> extends SignalCell { value: T }
interface Reaction {
  run: () => void;
  cells: SignalCell[];
  // The cell it computes; none for an effect.
  gives: SignalCell | undefined;
  waiting: boolean;
  ended: boolean;
  // How many times it ran since the queue started to run.
  turns: number;
}
interface SignalListener { tell: () => void; waiting: boolean; ended: boolean }

export interface Signal<T> {
  nodeKind: 5;
  cell: SignalCell;
  get(): T;
  set(value: T): void;
  update(updater: (value: T) => T): void;
  subscribe(listener: (value: T) => void): () => void;
}
export type ReactiveScalar = string | number | boolean | null | undefined;

// Who created an effect or something computed: releasing it ends them.
export interface OwnerScope {
  // None until there is one: most components have nothing to undo.
  cleanups: (() => void)[] | undefined;
  // It created something that has to go on while it does, signals included.
  owns: boolean;
  ended: boolean;
  // Of a component: what a library keeps with it from one run to the next (`instances.ts` of the engine).
  state: ComponentState | undefined;
}
// WAITING: it is to be told when the page is laid out. SAME: the last run gave what the one before gave. WATCHER: the number of its place, for
// `tellWatcher`; -1 before it has one. `end`: the component left the page.
export interface ComponentState { waiting: boolean; same: boolean; watcher: number; end(): void }
export interface OwnedRun<T> { value: T; cells: SignalCell[] }

let readCells: SignalCell[] | undefined;
let currentRun = 0, lastRun = 0;
let currentScope: OwnerScope | undefined;

export function newOwnerScope(): OwnerScope { return { cleanups: undefined, owns: false, ended: false, state: undefined }; }
export function ownsSomething(scope: OwnerScope): boolean { return scope.owns || scope.state !== undefined; }
// Ends what it created, the last first, and leaves it ready for another run.
export function releaseOwnerScope(scope: OwnerScope): void {
  const cleanups = scope.cleanups;
  scope.owns = false;
  if (cleanups === undefined) return;
  scope.cleanups = undefined;
  for (let i = cleanups.length - 1; i >= 0; i--) cleanups[i]?.();
}
function endWith(scope: OwnerScope | undefined, cleanup: () => void): void {
  if (scope === undefined) return;
  if (scope.ended) { cleanup(); return; }
  scope.owns = true;
  if (scope.cleanups === undefined) scope.cleanups = [cleanup]; else scope.cleanups.push(cleanup);
}
// What the component or the effect that runs now has to undo when it ends.
export function endWithOwner(cleanup: () => void): void { endWith(currentScope, cleanup); }
// Runs a task for a scope and says which signals it read.
export function runOwned<T>(task: () => T, scope: OwnerScope): OwnedRun<T> {
  const cells: SignalCell[] = [], cellsBefore = readCells, runBefore = currentRun, scopeBefore = currentScope;
  lastRun += 1;
  readCells = cells;
  currentRun = lastRun;
  currentScope = scope;
  try {
    const value = task();
    return { value, cells };
  } finally {
    readCells = cellsBefore;
    currentRun = runBefore;
    currentScope = scopeBefore;
  }
}

export function newCell<T>(value: T): ValueCell<T> {
  if (currentScope !== undefined) currentScope.owns = true;
  return { value, level: 0, reactions: [], listeners: [], watchers: [], readBy: 0 };
}
export function readCell<T>(cell: ValueCell<T>): T {
  if (readCells !== undefined && cell.readBy !== currentRun) {
    cell.readBy = currentRun;
    readCells.push(cell);
  }
  return cell.value;
}
export function writeCell<T>(cell: ValueCell<T>, value: T): void {
  if (cell.value === value) return;
  cell.value = value;
  contentTouched = true;
  const first = changedWatchers.length === 0;
  for (const watcher of cell.watchers) changedWatchers.push(watcher);
  if (first && tellChanged !== undefined && changedWatchers.length > 0) tellChanged();
  for (const reaction of cell.reactions) queueReaction(reaction);
  for (const listener of cell.listeners) if (!listener.waiting) { listener.waiting = true; waitingListeners.push(listener); }
  if (transactionDepth === 0) runQueue();
}
function signalOf<T>(cell: ValueCell<T>): Signal<T> {
  return {
    nodeKind: 5,
    cell,
    get: (): T => readCell(cell),
    set: (value: T): void => writeCell(cell, value),
    update: (updater: (value: T) => T): void => writeCell(cell, updater(cell.value)),
    subscribe: (listener: (value: T) => void): (() => void) => {
      const own: SignalListener = { tell: (): void => listener(cell.value), waiting: false, ended: false };
      cell.listeners.push(own);
      return (): void => { own.ended = true; cell.listeners = cell.listeners.filter((other) => other !== own); };
    },
  };
}
export function signal<T>(value: T): Signal<T> { return signalOf(newCell(value)); }

// The cells a reaction reads now, in place of those it read before.
function follow(reaction: Reaction, cells: SignalCell[]): void {
  const before = reaction.cells;
  let same = before.length === cells.length;
  for (let i = 0; same && i < cells.length; i++) same = before[i] === cells[i];
  if (!same) {
    unfollow(reaction);
    reaction.cells = cells;
    for (const cell of cells) cell.reactions.push(reaction);
  }
  const gives = reaction.gives;
  if (gives === undefined) return;
  let level = 1;
  for (const cell of cells) if (cell.level >= level) level = cell.level + 1;
  gives.level = level;
}
function unfollow(reaction: Reaction): void {
  for (const cell of reaction.cells) {
    const at = cell.reactions.indexOf(reaction);
    if (at >= 0) cell.reactions.splice(at, 1);
  }
  reaction.cells = [];
}
function newReaction(gives: SignalCell | undefined): Reaction {
  return { run: (): void => {}, cells: [], gives, waiting: false, ended: false, turns: 0 };
}
function endReaction(reaction: Reaction, scope: OwnerScope): void {
  if (reaction.ended) return;
  reaction.ended = true;
  scope.ended = true;
  unfollow(reaction);
  releaseOwnerScope(scope);
}

// Runs the task now and again when a signal it read changes. Returns what ends it.
export function effect(task: () => void): () => void {
  const scope = newOwnerScope(), reaction = newReaction(undefined);
  reaction.run = (): void => {
    releaseOwnerScope(scope);
    const run = runOwned(task, scope);
    if (!reaction.ended) follow(reaction, run.cells);
  };
  const end = (): void => endReaction(reaction, scope);
  reaction.run();
  endWith(currentScope, end);
  return end;
}
export function computed<T>(make: () => T): Signal<T> {
  const scope = newOwnerScope(), first = runOwned(make, scope), cell = newCell(first.value), reaction = newReaction(cell);
  reaction.run = (): void => {
    releaseOwnerScope(scope);
    const next = runOwned(make, scope);
    if (reaction.ended) return;
    follow(reaction, next.cells);
    writeCell(cell, next.value);
  };
  follow(reaction, first.cells);
  endWith(currentScope, (): void => endReaction(reaction, scope));
  return signalOf(cell);
}
// What the compiler writes around an expression of JSX that is not a constant.
export function reactive<T>(make: () => T): Signal<T> { return computed(make); }

let transactionDepth = 0;
let queueRunning = false;
let waitingComputed: Reaction[] = [], waitingEffects: Reaction[] = [], waitingListeners: SignalListener[] = [];
// A reaction that still changes what it reads after this many turns never settles.
const MOST_TURNS = 100;

function queueReaction(reaction: Reaction): void {
  if (reaction.waiting) return;
  reaction.waiting = true;
  if (reaction.gives === undefined) waitingEffects.push(reaction); else waitingComputed.push(reaction);
}
// The nearest to the signals: what it reads is up to date already.
function nextComputed(): Reaction | undefined {
  let best = 0;
  for (let i = 1; i < waitingComputed.length; i++) if (levelOf(waitingComputed[i]) < levelOf(waitingComputed[best])) best = i;
  const next = waitingComputed[best], last = waitingComputed.pop();
  if (last !== undefined && last !== next) waitingComputed[best] = last;
  return next;
}
function levelOf(reaction: Reaction | undefined): number { return reaction?.gives?.level ?? 0; }

// Everything in the queue runs even if something in it throws; the first error is thrown at the end.
function runQueue(): void {
  if (queueRunning) return;
  queueRunning = true;
  const ran: Reaction[] = [], failures: unknown[] = [];
  while (waitingComputed.length + waitingEffects.length + waitingListeners.length > 0) {
    if (waitingComputed.length === 0 && waitingEffects.length === 0) {
      const listeners = waitingListeners;
      waitingListeners = [];
      for (const listener of listeners) {
        listener.waiting = false;
        if (listener.ended) continue;
        try { listener.tell(); } catch (error) { failures.push(error); }
      }
      continue;
    }
    let turn: Reaction[] = [];
    if (waitingComputed.length > 0) {
      const next = nextComputed();
      if (next !== undefined) turn.push(next);
    } else { turn = waitingEffects; waitingEffects = []; }
    for (const reaction of turn) {
      reaction.waiting = false;
      if (reaction.ended) continue;
      if (reaction.turns === 0) ran.push(reaction);
      reaction.turns += 1;
      try {
        if (reaction.turns > MOST_TURNS) throw new Error("[ts-native-ui] a computed value or an effect keeps changing a signal it reads");
        reaction.run();
      } catch (error) { failures.push(error); }
    }
  }
  for (const reaction of ran) reaction.turns = 0;
  queueRunning = false;
  if (contentTouched) { contentTouched = false; contentRevision += 1; }
  if (failures.length > 0) throw failures[0];
}
// The signals the task sets are told to who read them after it, all at once.
export function runReactiveTransaction<T>(task: () => T): T {
  transactionDepth += 1;
  try { return task(); } finally {
    transactionDepth -= 1;
    if (transactionDepth === 0) runQueue();
  }
}

// How many times what the page shows may have changed.
let contentRevision = 0, contentTouched = false;
export function getContentRevision(): number { return contentRevision; }
export function markContentChanged(): void {
  if (transactionDepth > 0 || queueRunning) contentTouched = true; else contentRevision += 1;
}

let changedWatchers: number[] = [];
// The numbers of who shows something that changed since the last call; the same one may come twice.
export function takeChangedWatchers(): number[] {
  const changed = changedWatchers;
  if (changed.length > 0) changedWatchers = [];
  return changed;
}
// Something that is not in a signal changed for this one.
export function tellWatcher(watcher: number): void {
  if (watcher < 0) return;
  const first = changedWatchers.length === 0;
  changedWatchers.push(watcher);
  markContentChanged();
  if (first) tellChanged?.();
}
let tellChanged: (() => void) | undefined = undefined;
// TELL runs when what the page shows changes and nobody took the change before: a component of the system may set a signal at any time.
export function onChangedWatchers(tell: (() => void) | undefined): void { tellChanged = tell; }
/** The page is asked for a frame, whatever changed: an event of the system came, and what it left after an `await` runs at the start of one. */
export function askForFrame(): void { tellChanged?.(); }
export function hasChangedWatchers(): boolean { return changedWatchers.length > 0; }
export function watchSignals(cells: SignalCell[], watcher: number): void { for (const cell of cells) cell.watchers.push(watcher); }
export function unwatchSignals(cells: SignalCell[], watcher: number): void {
  for (const { watchers } of cells) {
    const at = watchers.indexOf(watcher), last = watchers.pop();
    if (at >= 0 && at < watchers.length && last !== undefined) watchers[at] = last;
    else if (at < 0 && last !== undefined) watchers.push(last);
  }
}
