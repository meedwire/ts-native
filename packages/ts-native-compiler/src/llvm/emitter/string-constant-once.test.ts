// See `./README.md` for maintenance contracts and parity rules. Each text of the program is written once.
import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileToAssembly } from "../../index.ts";

const directory = mkdtempSync(join(tmpdir(), "string-constant-once-"));
afterAll(() => rmSync(directory, { recursive: true, force: true }));

test("the text of a variable is in the program once", () => {
  const entry = join(directory, "main.ts");
  writeFileSync(entry, `import { console } from "native:console";
const one = "first text";
function show(): void { const two = "second text"; let three = one; three = "third text"; console.log(one, two, three); }
show();
`);
  const { assembly, diagnostics } = compileToAssembly({ entry });
  expect(diagnostics).toEqual([]);
  for (const text of ["first text", "second text", "third text"]) expect(assembly.split(text).length - 1).toBe(1);
}, 60_000);
