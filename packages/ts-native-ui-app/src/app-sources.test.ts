import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { showsFarPictures, sourcesOf, writesLinks } from "./app-sources.ts";

const root = mkdtempSync(join(tmpdir(), "ntui-sources-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

test("what a build wrote in the folder of the app is not a source of the app", () => {
  for (const [file, text] of [["app/index.tsx", "one"], ["ui.tsx", "two"], ["types.d.ts", "no"], ["dist/android/app/page.tsx", '<a href="/">'], ["node_modules/x/index.ts", "no"], [".cache/x.ts", "no"]] as const) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  expect(sourcesOf(root)).toEqual(["one", "two"]);
  expect(writesLinks(sourcesOf(root))).toBe(false);
});

test("only an app that may show a picture of the network has what downloads one", () => {
  for (const own of ['<img src="logo.png" />', "<img src={'logo.png'} />", '<Image source={require("./logo.png")} />', 'fetch("https://a.test/orders")', '<a href="https://a.test">'])
    expect([own, showsFarPictures("", [own])]).toEqual([own, false]);
  for (const far of ['<img src="https://a.test/a.png" />', "<img src={photo} />", "<Image source={{ uri: row.photo }} />", "<img src={`https://a.test/${id}`} />"])
    expect([far, showsFarPictures("", [far])]).toEqual([far, true]);
  expect(showsFarPictures(".a { background: url(https://a.test/a.png); }", [])).toBe(true);
});
