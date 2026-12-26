import { expect, test } from "bun:test";
import ts from "typescript";
import { createJsxRuntimeImporter } from "./jsx-runtime-import.ts";
import { automaticJsxRuntime, readTsxRuntimeBindings } from "./tsx.ts";

const files: Record<string, string> = {
  "/app/tsconfig.json": `{ "compilerOptions": { "jsxImportSource": "some-ui" } }`,
  "/plain/tsconfig.json": `{ "compilerOptions": {} }`,
};
const read = (path: string): string | undefined => files[path];
const parse = (path: string, text: string): ts.SourceFile => ts.createSourceFile(path, text, ts.ScriptTarget.ESNext, true);
const importer = (): ((source: ts.SourceFile) => ts.SourceFile) => createJsxRuntimeImporter(read);

test("a file with JSX gets the runtime of the nearest tsconfig.json, after its last line", () => {
  const text = `import { Fragment } from "./own.tsx";\nexport const a = <b />;`, made = importer()(parse("/app/screens/a.tsx", text));
  expect(made.text).toBe(`${text}\nimport "some-ui/jsx-runtime";\n`);
  expect(automaticJsxRuntime(made)).toBe(true);
  // `Fragment` of another module is one component more, not a second runtime.
  expect(readTsxRuntimeBindings(made)).toMatchObject({ moduleSpecifier: "some-ui/jsx-runtime", fragmentLocalName: null, errors: [] });
});

test("what needs no runtime, has its own or has none configured stays as it is", () => {
  for (const [path, text] of [
    ["/app/a.tsx", "export const a = 1;"],
    ["/app/a.ts", "export const a = 1;"],
    ["/app/a.tsx", `import { Fragment, jsx, jsxs } from "other/jsx-runtime";\nexport const a = <b />;`],
    ["/plain/a.tsx", "export const a = <b />;"],
    ["/none/a.tsx", "export const a = <b />;"],
  ] as const) {
    const source = parse(path, text);
    expect(importer()(source)).toBe(source);
  }
});
