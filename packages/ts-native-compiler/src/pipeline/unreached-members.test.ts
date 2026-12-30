import { afterAll, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { compileToAssembly } from "../index.ts";

const place = mkdtempSync(join(tmpdir(), "ntsc-unreached-members-"));
afterAll(() => rmSync(place, { recursive: true, force: true }));
let made = 0;
/** The members of `NSMenu` that are compiled, and whether the class of its items is. */
function compiled(rest: string, start = 'import { NSMenu } from "apple:AppKit";\nconst menu = NSMenu.initWithTitle("x");\n'): { members: string[]; hasItems: boolean } {
  const entry = join(place, `case${made += 1}.ts`);
  writeFileSync(entry, `import { console } from "native:console";\n${start}${rest}\n`);
  const { success, assembly, diagnostics } = compileToAssembly({ entry, platform: "darwin", arch: "arm64" });
  expect(success, JSON.stringify(diagnostics)).toBe(true);
  const members = new Set([...assembly.matchAll(/__class_method_NSMenu_(?:static_)?(?:__ntsc_[gs]et_)?([A-Za-z]+)_\d+/g)].map((one) => one[1] ?? ""));
  return { members: [...members].filter((name) => name !== "nativeWrap").sort(), hasItems: /__class_method_NSMenuItem_/.test(assembly) };
}

describe.skipIf(process.platform !== "darwin")("what the program does not reach of the system", () => {
  test("a name in a comment, or of something else, compiles nothing", () => {
    const alone = compiled("console.log(menu.title);");
    expect(alone).toEqual({ members: ["initWithTitle", "title"], hasItems: false });
    expect(compiled("// removeItem\nconsole.log(menu.title);")).toEqual(alone);
    // The store of `native-kv`: a menu has no `getItem`, so it is never one.
    expect(compiled(`interface Kept { getItem(name: string): string | null; removeItem(name: string): void }
const all = new Map<string, string>();
const kept: Kept = { getItem: (name) => all.get(name) ?? null, removeItem(name) { all.delete(name); } };
kept.removeItem("a");
const table: Record<string, string> = { removeItem: "b" };
console.log(menu.title, table["removeItem"] ?? "");`, 'import { Map } from "native:map";\nimport { NSMenu } from "apple:AppKit";\nconst menu = NSMenu.initWithTitle("x");\n')).toEqual(alone);
  }, 120_000);

  test("a member stays however it is read", () => {
    expect(compiled("menu.removeAllItems();").members).toContain("removeAllItems");
    expect(compiled('menu["removeAllItems"]();').members).toContain("removeAllItems");
    expect(compiled("const { title } = menu; console.log(title);").members).toContain("title");
    expect(compiled('let title = ""; ({ title } = menu); console.log(title);').members).toContain("title");
    expect(compiled("function told({ title: name }: NSMenu): string { return name; }\nconsole.log(told(menu));").members).toContain("title");
    expect(compiled("function first(all: NSMenu | null): string { return all?.title ?? \"\"; }\nconsole.log(first(menu));").members).toContain("title");
    expect(compiled("function named<T extends NSMenu>(one: T): string { return one.title; }\nconsole.log(named(menu));").members).toContain("title");
  }, 240_000);

  test("a member stays when it is read through a type of the program that a menu fits", () => {
    expect(compiled("interface Titled { get title(): string }\nfunction told(one: Titled): string { return one.title; }\nconsole.log(told(menu));").members).toContain("title");
    expect(compiled("interface Emptied { removeAllItems(): void; update?(): void }\nfunction empty(one: Emptied): void { one.update?.(); }\nempty(menu);").members).toContain("update");
    expect(compiled("interface Kept { getItem(): void; removeAllItems(): void }\nfunction empty(one: Omit<Kept, \"getItem\">): void { one.removeAllItems(); }\nempty(menu);").members).toContain("removeAllItems");
  }, 120_000);

  test("a member stays of what the program adds to: a class over one of the system, and an intersection", () => {
    const both = "interface Both { extra: number; removeAllItems(): void }\nfunction empty(one: Both): number { one.removeAllItems(); return one.extra; }\n";
    const mine = compiled(`class Mine extends NSMenu { extra = 1; constructor(at: ptr) { super(at); } told(): string { return this.title; } }
${both}const mine = new Mine(menu.nativeReference);
console.log(mine.told(), empty(mine));`, 'import type { ptr } from "native:ffi";\nimport { NSMenu } from "apple:AppKit";\nconst menu = NSMenu.initWithTitle("x");\n');
    expect(mine.members).toEqual(["initWithTitle", "removeAllItems", "title"]);
    expect(compiled(`${both}const mine: NSMenu & { extra: number } = Object.assign(menu, { extra: 3 });\nconsole.log(mine.title, empty(mine));`).members).toEqual(["initWithTitle", "removeAllItems", "title"]);
  }, 120_000);

  test("all of a module that is taken whole stays", () => {
    const { members } = compiled('const menu = AppKit.NSMenu.initWithTitle("x");\nmenu.removeAllItems();\n// autoenablesItems', 'import * as AppKit from "apple:AppKit";\n');
    expect(members).toEqual(["autoenablesItems", "initWithTitle", "removeAllItems"]);
  }, 120_000);

  test("a member that leads to another class keeps that one", () => {
    const { members, hasItems } = compiled("for (const one of menu.itemArray) console.log(one.title);");
    expect({ members, hasItems }).toEqual({ members: ["initWithTitle", "itemArray", "title"], hasItems: true });
  }, 120_000);
});

// The Java of the program is asked for by names in texts, and what Java calls is a function that the program gave it.
describe.skipIf(!existsSync(join(process.env.ANDROID_HOME ?? join(homedir(), "Library/Android/sdk"), "platforms")))("what the program does not reach of Android", () => {
  const compiledFor = (rest: string): string[] => {
    const entry = join(place, `case${made += 1}.ts`);
    writeFileSync(entry, `import { Iterator } from "android:java.util";\nimport { StringBuilder } from "android:java.lang";\n${rest}\n`);
    const { success, assembly, diagnostics } = compileToAssembly({ entry, platform: "android", arch: "arm64", artifactMode: "shared" });
    expect(success, JSON.stringify(diagnostics)).toBe(true);
    return [...new Set([...assembly.matchAll(/__class_method_(?:java_[a-z]+_)?(StringBuilder|Iterator)_(?:static_)?([A-Za-z]+)_\d+/g)].map((one) => `${one[1]}.${one[2]}`))].sort();
  };
  test("a name of something else compiles nothing, and what is called stays", () => {
    const found = compiledFor(`const kept = { reverse: (): string => "x", ofTheProgram: 1 };\nexport function Java_Run_told(): string { const text = new StringBuilder(); text.append("a"); return text.toString() + kept.reverse(); }`);
    expect(found).toContain("StringBuilder.append");
    expect(found).not.toContain("StringBuilder.reverse");
    expect(compiledFor(`export function Java_Run_told(): string { return new StringBuilder("ab").reverse().toString(); }`)).toContain("StringBuilder.reverse");
  }, 120_000);
  test("what Java calls stays", () => {
    expect(compiledFor(`export function Java_Run_next(): boolean { const all = Iterator.implement({ hasNext: () => false, next: () => "a" }); return all.hasNext(); }`)).toContain("Iterator.hasNext");
  }, 120_000);
});
