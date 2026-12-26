import { console } from "native:console";
console.log("base");
export const gate: number = await Promise.resolve(3);
export class Animal { constructor(readonly name: string) {} say(): string { return `${this.name} ${gate}`; } static count = 0; }
export enum Color { Red = 1, Blue }
export const { left, right: [middle] } = await Promise.resolve({ left: "l", right: ["m", "n"] });
export let counter = 0;
export function bump(): number { counter += 1; return counter; }
export default class Main { value = gate; }
