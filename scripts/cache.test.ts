import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { checkouts, heldBy, refusal, temporaries } from "./cache.ts";

function repository(): string {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "repository-"))), git = (...args: string[]) => {
    const ran = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: root, encoding: "utf8" });
    if (ran.status !== 0) throw new Error(ran.stderr);
  };
  for (const folder of [".cache/proof", ".cache/ui-chrome", ".cache/coord", ".cache/kept", "artifacts/app", "src"]) {
    mkdirSync(join(root, folder), { recursive: true });
    writeFileSync(join(root, folder, "file"), "12345");
  }
  git("init", "-q");
  git("add", "-f", "src", ".cache/kept");
  git("commit", "-qm", "x");
  git("worktree", "add", "-q", ".cache/tree/deep");
  mkdirSync(join(root, ".cache/tree/deep/.cache/inner"), { recursive: true });
  return root;
}

test("what is source, versioned, a checkout or in use never goes", () => {
  const root = repository(), roots = checkouts(root), why = (path: string, commands = "") => refusal(join(root, path), roots, commands);
  expect(roots).toEqual([root, join(root, ".cache/tree/deep")]);
  expect([why(".cache/proof"), why("artifacts/app"), why(".cache/tree/deep/.cache/inner")]).toEqual([undefined, undefined, undefined]);
  expect(why("src")).toContain("não é uma pasta");
  expect(why(".cache")).toContain("não é uma pasta");
  expect(why(".cache/kept")).toContain("versionado");
  expect(why(".cache/coord")).toContain("trava");
  expect(why(".cache/tree")).toContain("checkout");
  expect(why(".cache/tree/deep")).toContain("checkout");
  expect(why(".cache/proof", `node ${root}/.cache/proof/file`)).toContain("processo");
  expect(refusal("/usr/local", roots, "")).toContain("deste projeto");
  expect(refusal(join(realpathSync(tmpdir()), "of-another"), roots, "")).toContain("deste projeto");
});

test("only the folders that a tool makes again go without a name", () => {
  expect(heldBy(repository()).filter((one) => one.again).map((one) => one.path.split("/").pop())).toEqual(["ui-chrome"]);
});

test("a temporary is old one day after the last write in it", () => {
  const folder = mkdtempSync(join(tmpdir(), "system-")), then = new Date(Date.now() - 2 * 86_400_000);
  for (const name of ["ntui-old", "ntui-new", "of-another"]) {
    mkdirSync(join(folder, name));
    writeFileSync(join(folder, name, "file"), "12345");
    if (name === "ntui-new") utimesSync(join(folder, name), then, then);
    else for (const path of [join(folder, name, "file"), join(folder, name)]) utimesSync(path, then, then);
  }
  expect(temporaries(folder).map((one) => [one.path.split("/").pop(), one.again])).toEqual(expect.arrayContaining([["ntui-old", true], ["ntui-new", false]]));
  expect(temporaries(folder)).toHaveLength(2);
});

test("`clean --dry` says what stays and takes nothing", () => {
  const cache = mkdtempSync(join(tmpdir(), "cache-")), here = resolve(import.meta.dir, "..", ".cache/of-the-test");
  mkdirSync(here, { recursive: true });
  const ran = (...args: string[]) => spawnSync("bun", [resolve(import.meta.dir, "cache.ts"), "clean", ...args], { encoding: "utf8", env: { ...process.env, TS_NATIVE_CACHE: cache } });
  expect(ran("--dry", here, "/usr/local").stdout).toContain("fica  /usr/local: não é deste projeto");
  expect(existsSync(here)).toBe(true);
});
