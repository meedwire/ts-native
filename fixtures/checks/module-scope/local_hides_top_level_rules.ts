import "native:string";

// `selector` and `table` are of the top level in the other module: here they are locals and mean what is written here.
export interface Rule { name: string; valid: boolean }
const made = (name: string): Rule => ({ name, valid: name.length > 0 });

export function rulesOf(names: string[]): string {
  const all: Rule[] = [];
  for (let i = 0; i < names.length; i++) {
    const selector = made(names[i]!);
    if (selector.valid) all.push(selector);
  }
  return all.map((one) => one.name).join(",");
}

export function scopes(selector: string): string {
  let out = [selector].join("");
  for (const selector of ["p", "q"]) { const kept = [selector]; out += " " + kept[0]!; }
  for (let selector = 0; selector < 2; selector++) out += String([selector][0]!);
  switch (out.length) {
    case 0: return out;
    default: { const selector = "z"; out += [selector].join(""); }
  }
  try { throw new Error("no"); } catch (selector) { out += selector instanceof Error ? selector.message : "?"; }
  let table = 1;
  const add = (selector: number): number => { table += selector; return table; };
  add(2);
  return out + String([selector].length + table);
}

export async function later(selector: string): Promise<string> {
  const first = await Promise.resolve(selector);
  return [first, selector].join("/");
}
