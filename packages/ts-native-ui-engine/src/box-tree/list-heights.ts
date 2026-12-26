// The heights of the rows of a list, in px, as a tree of sums: one height changes and the offset of any row is known in log(n) steps.
export interface ListHeights {
  keys: string[];
  // Rows in the order of their keys, to find one by its key.
  byKey: number[];
  measured: boolean[];
  // Root at 1, row i at BASE + i, zero in the leaves with no row.
  base: number;
  sums: number[];
}
export interface ListWindow { start: number; end: number; before: number; after: number; total: number; scrollTop: number }

function rowOfKey(list: ListHeights, key: string): number {
  let from = 0, to = list.byKey.length;
  while (from < to) {
    const middle = Math.floor((from + to) / 2), row = list.byKey[middle]!, there = list.keys[row]!;
    if (there === key) return row;
    if (there < key) from = middle + 1;
    else to = middle;
  }
  return -1;
}
// What was measured goes along with its key; a guess does not.
export function listHeights(keys: string[], guess: number, previous?: ListHeights): ListHeights {
  if (!Number.isFinite(guess) || guess <= 0) throw new Error("The estimated height of a list row must be positive and finite");
  let base = 1;
  while (base < keys.length) base *= 2;
  const own: string[] = [], byKey: number[] = [], measured: boolean[] = [], sums: number[] = [];
  for (let i = 0; i < base * 2; i++) sums.push(0);
  for (let i = 0; i < keys.length; i++) {
    const row = previous === undefined ? -1 : rowOfKey(previous, keys[i]!), known = previous !== undefined && row >= 0 && previous.measured[row] === true;
    own.push(keys[i]!);
    byKey.push(i);
    measured.push(known);
    sums[base + i] = known ? previous.sums[previous.base + row]! : guess;
  }
  byKey.sort((a, b) => own[a]! === own[b]! ? 0 : own[a]! < own[b]! ? -1 : 1);
  for (let i = 1; i < byKey.length; i++) if (own[byKey[i - 1]!] === own[byKey[i]!]) throw new Error("Two rows of a list have the key " + own[byKey[i]!]!);
  for (let i = base - 1; i > 0; i--) sums[i] = sums[i * 2]! + sums[i * 2 + 1]!;
  return { keys: own, byKey, measured, base, sums };
}
export function heightOf(list: ListHeights, row: number): number { return list.sums[list.base + row]!; }
// 0 = a row that takes no space.
export function measureRow(list: ListHeights, row: number, height: number): void {
  if (row < 0 || row >= list.keys.length || !Number.isFinite(height) || height < 0) return;
  let node = list.base + row;
  list.measured[row] = true;
  if (list.sums[node] === height) return;
  list.sums[node] = height;
  while (node > 1) {
    node = Math.floor(node / 2);
    list.sums[node] = list.sums[node * 2]! + list.sums[node * 2 + 1]!;
  }
}
// The height of the rows before one; of all of them for the row past the last. It adds in the order `rowAt` does, so that a fraction rounds the
// same way in both.
export function listOffset(list: ListHeights, row: number): number {
  if (row >= list.keys.length) return list.sums[1]!;
  let node = 1, left = Math.max(0, Math.floor(row)), offset = 0;
  for (let span = list.base; span > 1;) {
    span /= 2;
    node *= 2;
    if (left >= span) {
      offset += list.sums[node]!;
      left -= span;
      node++;
    }
  }
  return offset;
}
// The first row that ends after an offset, or, for the end of a window, at it.
export function rowAt(list: ListHeights, offset: number, end: boolean): number {
  let node = 1, before = 0;
  while (node < list.base) {
    node *= 2;
    const edge = before + list.sums[node]!;
    if (edge < offset || (!end && edge === offset)) {
      before = edge;
      node++;
    }
  }
  return Math.min(list.keys.length, node - list.base);
}
// The rows from START to END that a view of a height shows from `top`, and `around` px more on each side.
export function listWindow(list: ListHeights, top: number, view: number, around: number): ListWindow {
  const total = list.sums[1]!, scrollTop = Math.max(0, Math.min(top, total - view)), from = Math.max(0, scrollTop - around), to = Math.min(total, scrollTop + view + around);
  const start = from >= total ? list.keys.length : rowAt(list, from, false), end = to <= from ? start : Math.min(list.keys.length, rowAt(list, to, true) + 1);
  return { start, end, before: listOffset(list, start), after: total - listOffset(list, end), total, scrollTop };
}
