import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileToAssembly } from "../index.ts";

const dir = mkdtempSync(join(tmpdir(), "unproven-cast-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const HEAD = `import { console } from "native:console";
import { Map } from "native:map";
interface Item { id: number; note?: string }
class Box { size = 1; }
declare const value: object, maybe: object | null, empty: {}, item: Item, items: Item[];
const show = (one: unknown): void => console.log(typeof one);
`;
function refusals(body: string): string[] {
  const entry = join(dir, "main.ts");
  writeFileSync(entry, `${HEAD}${body}\n`);
  return compileToAssembly({ entry, diagnosticsOnly: true }).diagnostics.filter((one) => one.severity === "error").map((one) => one.message);
}

// The source, as the message names it.
const refused: [string, string][] = [
  ["show(value as Item);", "`object` para `Item`"],
  ["show(<Item>value);", "`object` para `Item`"],
  ["show((value as Item).id);", "`object` para `Item`"],
  ["show(empty as Item);", "`{}` para `Item`"],
  ["show({} as Item);", "`{}` para `Item`"],
  ["show(maybe as Item);", "`object` para `Item`"],
  ["show(maybe as Item | null);", "`object` para `Item | null`"],
  ["show(value as Box);", "`object` para `Box`"],
  ["show(value as number[]);", "`object` para `number[]`"],
  ["show(item as object as Box);", "`object` para `Box`"],
  ["show(value as Record<string, number>);", "`object` para `Record<string, number>`"],
  ["show([value] as Item[]);", "`object[]` para `Item[]`"],
  ["const all = new Map<string, object>(); show(all as Map<string, Item>);", "`Map<string, object>` para `Map<string, Item>`"],
];
const taken = [
  "show(item as object);",
  "show(item as {});",
  "show(value as {});",
  "show(value as object | null);",
  "show(maybe as object | null | undefined);",
  "show(items as object[]);",
  "show(items as readonly Item[]);",
  "show({} as { note?: string });",
  "show({} as const);",
  "show([{}] as const);",
  "show({ id: 1 } as Item);",
  "show('a' as string | number);",
  "if (value instanceof Box) show(value as Box);",
  "if ('id' in value && typeof value.id === 'number') show(value.id);",
];

test("a cast from a type that promises nothing is refused, and says what to write", () => {
  for (const [body, words] of refused) {
    const said = refusals(body).join("\n");
    expect(said, body).toContain(`conversão de ${words} sem prova`);
    expect(said, body).toContain("`in`, `instanceof` ou `typeof`");
  }
}, 120000);

test("a cast to a wider type, or to what the checker already knows, goes on", () => {
  for (const body of taken) expect(refusals(body), body).toEqual([]);
}, 120000);
