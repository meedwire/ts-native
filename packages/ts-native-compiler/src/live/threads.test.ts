import { afterAll, beforeAll, expect, test } from "bun:test";
import type { LiveUpdate } from "./session.ts";
import { LOADER, RUNS, TestProgram } from "./test-program.ts";

// One program, alive from the first test to the last. `held` is three calculations for one thread: the second goes on until the test
// lets it end, and the third waits for it.
const PROGRAM = `import { console } from "native:console";
import { held, squares, text } from "./change.ts";
import { keep, name } from "./keep.ts";
let shown = 0;
async function tell(turn: number): Promise<void> {
  const said = text(), values = await squares(), kept = await keep(1);
  console.log("say", said, values.join(","), name(), kept);
  console.log("held", turn, await held(turn));
}
function show(): void { void tell(shown); shown += 1; }
${LOADER}`;
const CHANGE = `import "native:string";
import { existsSync } from "native:fs";
import { parallel } from "native:threads";
let count = 0;
const factors: readonly number[] = [1, 2];
function mark(): string { return "old"; }
function square(n: number): number { return n * n * factors[1]!; }
export function text(): string { count += 1; return "one " + String(count); }
export function squares(): Promise<number[]> { return parallel([1, 2, 3], square); }
export async function held(turn: number): Promise<string> {
  const parts = await parallel([0, 1, 2], (n) => {
    const before = mark();
    while (n === 1 && !existsSync("__FOLDER__/go-" + String(turn))) {}
    return before + " " + mark();
  }, { threads: 1 });
  return parts.join(" ");
}
`;
const KEEP = `import { existsSync } from "native:fs";
import { worker } from "native:threads";
const keeper = worker(() => {
  let sum = 0;
  return (more: number): number => { if (!existsSync("__FOLDER__/none")) sum += more; return sum; };
});
export function name(): string { return "sum"; }
export function keep(more: number): Promise<number> { return keeper.send(more); }
`;

const all = (word: string): string => Array.from({ length: 6 }, () => word).join(" ");

let program: TestProgram | undefined;
function alive(): TestProgram { if (program === undefined) throw new Error("the program did not start"); return program; }
const line = (): Promise<unknown> => alive().line();
const save = (change: (text: string) => string): LiveUpdate => alive().save("change.ts", change);

beforeAll(() => { if (RUNS) program = new TestProgram({ "main.ts": PROGRAM, "change.ts": CHANGE, "keep.ts": KEEP }); }, 120_000);
afterAll(() => program?.close());

test.skipIf(!RUNS)("the program's own code changes, and the calculation that is going on ends as it began", async () => {
  expect(await line()).toBe("say one 1 2,8,18 sum 1");
  const update = save((text) => text.replace('"one "', '"two "'));
  // The threads go on with the code that they have.
  expect(update).toEqual({ kind: "patch", id: 1, files: expect.anything(), assembly: expect.not.stringContaining("__thread1") });
  expect(await line()).toBe("say two 2 2,8,18 sum 2");
  alive().put("go-0");
  expect(await line()).toBe(`held 0 ${all("old")}`);
}, 120_000);

test.skipIf(!RUNS)("what runs in a thread takes its new code, and what was asked before is answered by the code of before", async () => {
  expect(save((text) => text.replace("n * n *", "n * 100 *").replace('"old"', '"new"'))).toMatchObject({ kind: "patch" });
  expect(await line()).toBe("say two 3 200,400,600 sum 3");
  alive().put("go-1");
  expect(await line()).toBe(`held 1 ${all("old")}`);
  alive().put("go-2");
  expect(await line()).toBe(`held 2 ${all("new")}`);
}, 120_000);

test.skipIf(!RUNS)("a thread takes the new value of a constant, and functions and constants that it did not have", async () => {
  const more = "const extra: readonly number[] = [1000];\nfunction add(n: number): number { return n + extra[0]!; }\n";
  expect(save((text) => text.replace("[1, 2]", "[1, 3]").replace("return n * 100 * factors[1]!", "return add(n * factors[1]!)") + more)).toMatchObject({ kind: "patch" });
  expect(await line()).toBe("say two 4 1003,1006,1009 sum 4");
  alive().put("go-3");
  expect(await line()).toBe(`held 3 ${all("new")}`);
}, 120_000);

test.skipIf(!RUNS)("another function may go to a thread", async () => {
  expect(save((text) => text.replace("[1, 2, 3], square", "[1, 2, 3], (n) => n - 1"))).toMatchObject({ kind: "patch" });
  expect(await line()).toBe("say two 5 0,1,2 sum 5");
  alive().put("go-4");
  expect(await line()).toBe(`held 4 ${all("new")}`);
}, 120_000);

test.skipIf(!RUNS)("a task that reads what belongs to the program is a mistake, and the next save goes on", async () => {
  const wrong = save((text) => text.replace("(n) => n - 1", "(n) => n - text().length"));
  expect(wrong).toMatchObject({ kind: "errors" });
  expect(JSON.stringify(wrong)).toContain("`count` is a variable of the program's thread");
  expect(save((text) => text.replace("(n) => n - 1", "(n) => n - 2"))).toMatchObject({ kind: "patch" });
  expect(await line()).toBe("say two 6 -1,0,1 sum 6");
  alive().put("go-5");
  expect(await line()).toBe(`held 5 ${all("new")}`);
}, 120_000);

test.skipIf(!RUNS)("a worker goes on when something else of its file changes", async () => {
  expect(alive().save("keep.ts", (text) => text.replace('"sum"', '"all"'))).toMatchObject({ kind: "patch" });
  expect(await line()).toBe("say two 7 -1,0,1 all 7");
  alive().put("go-6");
  expect(await line()).toBe(`held 6 ${all("new")}`);
}, 120_000);

test.skipIf(!RUNS)("a worker keeps what it made with its old code: another code for it asks for a new start", () => {
  const update = alive().save("keep.ts", (text) => text.replace("sum += more", "sum += more * 2"));
  expect(update).toEqual({ kind: "restart", reason: expect.stringContaining("worker") });
}, 120_000);
