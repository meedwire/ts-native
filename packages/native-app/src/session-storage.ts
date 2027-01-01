// `sessionStorage`: texts in memory, which go with the process.
import { Map } from "native:map";
import type { Storage } from "./web-storage.ts";

export type { Storage } from "./web-storage.ts";

export class SessionStorage implements Storage {
  private readonly texts = new Map<string, string>();
  /** As in `localStorage`. */
  private keys: string[] | undefined;

  get length(): number { return this.texts.size; }
  key(index: number): string | null {
    this.keys ??= [...this.texts.keys()];
    return this.keys[index >>> 0] ?? null;
  }
  getItem(key: string): string | null { return this.texts.get(key) ?? null; }
  setItem(key: string, value: string): void {
    if (!this.texts.has(key)) this.keys = undefined;
    this.texts.set(key, value);
  }
  removeItem(key: string): void { if (this.texts.delete(key)) this.keys = undefined; }
  clear(): void {
    this.texts.clear();
    this.keys = undefined;
  }
}

export const sessionStorage: Storage = new SessionStorage();
