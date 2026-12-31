import { expect, test } from "bun:test";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { typeErrors } from "./ui-types.ts";

/** What a page may not write because it would do nothing: each line marked `bad` is refused with what to use, and no other line is. */
const PROGRAM = `import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { AppBar, type UINode } from "@meedwire/ts-native-ui";
export default function App(): UINode {
  return <div>
    <abbr title="a">a</abbr><time dateTime="2026">b</time><q>c</q><menu><li>d</li></menu><var>e</var><u>f</u>
    <input type="number" min={1} max="10" step={0.5} />
    <table><thead><tr><th>a</th></tr></thead><tbody><tr><td>b</td></tr></tbody></table>
    <canvas /> {/* bad */}
    <select value="a" disabled={false} onChange={(event) => event.value}><optgroup label="g" disabled><option value="a" selected label="A">a</option></optgroup><option disabled>b</option></select>
    <fieldset><legend>a</legend></fieldset>
    <input list="x" />
    <datalist id="x"><option value="a" /></datalist>
    <select multiple />{/* bad */}
    <select size={3} />{/* bad */}
    <input minLength={3} />{/* bad */}
    <input required />{/* bad */}
    <textarea minLength={3} />{/* bad */}
    <ol start={3} reversed type="a"><li value={2} type="I">a</li></ol>
    <ul type="square" />{/* bad */}
    <ol type="disc" />{/* bad */}
    <li value="dois" />{/* bad */}
    <AppBar side="top" className="a"><b>a</b></AppBar><AppBar /><AppBar system /><AppBar system title="a" id="b" className="c" style={{ background: "red" }} />
    <AppBar system><b>a</b></AppBar>{/* bad */}
    <AppBar system side="bottom" />{/* bad */}
    <AppBar title="a" />{/* bad */}
    <div style={{ display: "flex", ":hover": { display: "grid" } }} />
    <div style={{ display: "contents" }} />{/* bad */}
    <div style={{ ":hover": { display: "contents" } }} />{/* bad */}
  </div>;
}
`;
test("what would do nothing is refused by the types", async () => {
  const page = join(import.meta.dir, "ui-types/refused-program.tsx");
  writeFileSync(page, PROGRAM);
  try {
    const { errors, whole } = await typeErrors({ artifactMode: "shared", files: [page], sources: [] });
    expect(whole).toBe(true);
    const found = errors.map((line) => Number(/refused-program\.tsx:(\d+):/.exec(line)?.[1] ?? 0)), expected = PROGRAM.split("\n").flatMap((line, index) => (line.endsWith("/* bad */}") ? [index + 1] : []));
    expect([...new Set(found)].sort((a, b) => a - b)).toEqual(expected);
  } finally {
    rmSync(page, { force: true });
  }
}, 120000);
