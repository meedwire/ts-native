import { Animal } from "./base.ts";
export { Animal, Color, left, middle, bump } from "./base.ts";
export class Dog extends Animal { override say(): string { Animal.count += 1; return `dog ${super.say()}`; } }
