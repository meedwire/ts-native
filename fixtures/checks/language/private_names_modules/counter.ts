/** The class of another module, which one of ../private_names.ts extends with the same private names. */
export class Counter {
  #count = 0;
  #name: string;
  static #made = 0;

  constructor(name: string) {
    this.#name = name;
    Counter.#made += 1;
  }

  #step(by: number): void {
    this.#count += by;
  }

  add(by: number): this {
    this.#step(by);
    return this;
  }

  get #shown(): string {
    return `${this.#name}=${this.#count}`;
  }

  set #shown(text: string) {
    this.#name = `<${text}>`;
  }

  rename(text: string): void {
    this.#shown = text;
  }

  describe(): string {
    return this.#shown;
  }

  same(other: Counter): boolean {
    return other.#count === this.#count && other.#name === this.#name;
  }

  static made(): number {
    return Counter.#made;
  }

  static has(value: object): boolean {
    return #count in value;
  }
}
