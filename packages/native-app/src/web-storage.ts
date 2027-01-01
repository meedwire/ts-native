// What a program sees of `localStorage` and of `sessionStorage`.

/**
 * The `Storage` of the web, without the values as properties: `setItem` and `getItem` are the way in and out.
 * @entries use `getItem(chave)`, `setItem(chave, valor)` e `removeItem(chave)`, e percorra com `length` e `key(i)`
 */
export interface Storage {
  /** How many keys it has. */
  get length(): number;
  /** The key at `index`, or null after the last. The order is the same until a key enters or leaves. */
  key(index: number): string | null;
  /** The value of `key`, or null when there is none. */
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  clear(): void;
}
