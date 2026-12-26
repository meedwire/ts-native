import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileToAssembly } from "../index.ts";

const dir = mkdtempSync(join(tmpdir(), "generator-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function refusals(body: string): string[] {
  const entry = join(dir, "main.ts");
  writeFileSync(entry, `import { console } from "native:console";\n${body}\n`);
  return compileToAssembly({ entry, diagnosticsOnly: true }).diagnostics.map((one) => one.message);
}

test("a generator, its object and a `yield*` of one are taken", () =>
  expect(refusals("function* a(): Generator<number, void> { yield 1; } function* b(): Generator<number, void> { yield* a(); } const walk = b(); console.log(walk.next().done, walk.return().done);")).toEqual([]));

test("an async generator, and `for await` over one, over a list and over a stream are taken", () =>
  expect(refusals("async function* a(): AsyncGenerator<number> { yield 1; yield* a(); } for await (const one of a()) console.log(one); for await (const one of [Promise.resolve(1)]) console.log(one); for await (const one of new ReadableStream<number>()) console.log(one);")).toEqual([]));

for (const [what, body, teaches] of [
  ["`for await` of a text", "async function a(text: string): Promise<void> { for await (const one of text) console.log(one); } void a(\"ab\");", "`for await (const letra of [...texto])`"],
  ["`yield*` of a stream", "async function* a(from: ReadableStream<number>): AsyncGenerator<number> { yield* from; } console.log(typeof a);", "`for await (const parte of stream)`"],
  ["a stream as an async iterable", "async function a(from: AsyncIterable<number>): Promise<void> { for await (const one of from) console.log(one); } void a(new ReadableStream<number>());", "`for await (const parte of stream)`"],
  ["`yield*` of a text", "function* a(text: string): Generator<string> { yield* text; } for (const one of a(\"ab\")) console.log(one);", "`yield* [...texto]`"],
  ["`yield` in a `for...in`", "function* a(): Generator<string> { const o = { x: 1 }; for (const key in o) yield key; } for (const one of a()) console.log(one);", "`Object.keys(objeto)`"],
] as const) {
  test(`${what} is refused, with what to write`, () =>
    expect(refusals(body).filter((message) => message.includes(teaches))).toHaveLength(1));
}

const STREAM = "interface Kept { items: AsyncIterable<number>; } const stream = new ReadableStream<number>(); let kept: AsyncIterable<number> | undefined; const o: { a?: AsyncIterable<number> } = {}; ";
for (const [where, body] of [
  ["a shorthand property", "const items = stream; const all: Kept = { items }; console.log(all);"],
  ["a property", "const all: Kept = { items: stream }; console.log(all);"],
  ["`satisfies`", "const all = stream satisfies AsyncIterable<number>; console.log(all);"],
  ["`??=`", "kept ??= stream; console.log(kept);"],
  ["`||=`", "kept ||= stream; console.log(kept);"],
  ["a default in a pattern", "const { a = stream } = o; console.log(a);"],
  ["a side of `?:`", "kept = o.a === undefined ? stream : undefined; console.log(kept);"],
  ["parentheses", "kept = (stream); console.log(kept);"],
  ["the right of `??`", "kept = o.a ?? stream; console.log(kept);"],
  ["a list", "const all: AsyncIterable<number>[] = [stream]; console.log(all);"],
  ["a `return`", "const a = (): AsyncIterable<number> => { return stream; }; console.log(typeof a);"],
] as const) {
  test(`a stream as an async iterable is refused in ${where}`, () =>
    expect(refusals(STREAM + body).filter((message) => message.includes("`for await (const parte of stream)`"))).not.toEqual([]));
}
