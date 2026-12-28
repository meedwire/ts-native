import "native:string";

// The inputs of the cases. They are prepared outside what is measured.

export function words(n: number): string[] {
  const list: string[] = [];
  for (let i = 0; i < n; i++) list.push("item-" + i);
  return list;
}

export function numbers(n: number): number[] {
  const list: number[] = [];
  for (let i = 0; i < n; i++) list.push((i * 7919) % 100003);
  return list;
}

/** ASCII words with a comma between them. */
export function commas(n: number): string {
  return words(n).join(",");
}

/** The same with letters of more than one byte and a pair of surrogates. */
export function accented(n: number): string {
  const list: string[] = [];
  for (let i = 0; i < n; i++) list.push("ação-€🙂" + i);
  return list.join(",");
}

export function lines(n: number): string {
  return words(n).join("\n") + "\n";
}
