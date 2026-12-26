/**
 * Scope stack for lexical variable lookup and shadowing.
 *
 * See `./README.md` for maintenance contracts and parity rules.
 */
export class ScopeStack {
  private readonly parent: ScopeStack | null;
  private stack: Map<string, string>[] = [new Map()];

  constructor(parent: ScopeStack | null = null) {
    this.parent = parent;
  }

  push(): void {
    this.stack.push(new Map());
  }

  pop(): void {
    if (this.stack.length <= 1) return;
    this.stack.pop();
  }

  get(name: string): string | undefined {
    for (let i = this.stack.length - 1; i >= 0; i--) {
      const v = this.stack[i]!.get(name);
      if (v !== undefined) return v;
    }
    return this.parent?.get(name);
  }

  set(name: string, slot: string): void {
    this.stack[this.stack.length - 1]!.set(name, slot);
  }
}
