import "native:string";
export function first(name: string): string { return name.split(" ")[0] ?? name; }
export function label(text: string): string { return "<" + text + ">"; }
export const names = (): string => label("a") + head + total.toString();
const head = "head-a";
const total = 7;
export const tools = { label, first, inner: { head: "head-inner", tail: "tail-inner" }, list: [1, 2, 3] };
