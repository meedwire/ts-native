import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const inPackage = (name: string, file: string): string => readFileSync(resolve(dirname(fileURLToPath(import.meta.resolve(`${name}/package.json`))), file), "utf8");
// Names that the engine gives to itself: `native` is <NativeView>, and `input-*` are the kinds of <input>.
const INSIDE = /^(native$|input-)/;

// Bun takes any tag; the compiler refuses one without a type (TS2339), so a page that is right in Bun would not build (KNOWN_ISSUES §388).
test("every tag with a default style has a type in the JSX", () => {
  const styles = inPackage("@meedwire/ts-native-ui-css", "src/defaults/tag-defaults.ts"), types = inPackage("@meedwire/ts-native-ui", "src/jsx-types.ts");
  const styled = [...styles.matchAll(/(?:tagName: |heading\()"([^"]+)"/g)].map((found) => found[1] ?? "").filter((tag) => !INSIDE.test(tag));
  const body = /interface UIIntrinsicElements \{([^}]*)\}/.exec(types)?.[1] ?? "";
  const typed = new Set([...body.matchAll(/^ {2}(\w+):/gm)].map((found) => found[1] ?? ""));
  expect(styled.length).toBeGreaterThan(40);
  expect(styled.filter((tag) => !typed.has(tag))).toEqual([]);
});
