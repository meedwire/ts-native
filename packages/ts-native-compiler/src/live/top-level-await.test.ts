import { afterAll, beforeAll, expect, test } from "bun:test";
import type { LiveUpdate } from "./session.ts";
import { LOADER, RUNS, TestProgram } from "./test-program.ts";

const PROGRAM = `import { console } from "native:console";
import { text } from "./change.ts";
function show(): void { console.log("say", text()); }
${LOADER}`;
const CHANGE = `export const word = await Promise.resolve("one");
const shape = { size: 1 };
class Box { size = shape.size; tell(): string { return "box"; } }
export function text(): string { return word + " " + new Box().tell() + " " + new Box().size; }
`;

let program: TestProgram;
const save = (change: (text: string) => string): LiveUpdate => program.save("change.ts", change);

beforeAll(() => { if (RUNS) program = new TestProgram({ "main.ts": PROGRAM, "change.ts": CHANGE }); }, 120_000);
afterAll(() => { if (RUNS) program.close(); });

test.skipIf(!RUNS)("a function of a module with an `await` outside of a function takes its new code", async () => {
  expect(await program.line()).toBe("say one box 1");
  expect(save((text) => text.replace('word + " "', 'word + "-"'))).toMatchObject({ kind: "patch" });
  expect(await program.line()).toBe("say one-box 1");
}, 60_000);

test.skipIf(!RUNS)("a constant takes its new value", async () => {
  expect(save((text) => text.replace("size: 1", "size: 2"))).toMatchObject({ kind: "patch" });
  expect(await program.line()).toBe("say one-box 2");
}, 60_000);

test.skipIf(!RUNS)("a value that is waited for asks for a new start", () => {
  expect(save((text) => text.replace('resolve("one")', 'resolve("two")'))).toMatchObject({ kind: "restart", reason: expect.stringContaining("an `await` outside of a function changed") });
}, 60_000);
