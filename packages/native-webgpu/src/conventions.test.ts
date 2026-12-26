// ntsc's top level is one flat scope: a function or constant declared in two
// modules is a collision, and the last one wins. This package must have no
// duplicates among the files ntsc compiles.
import { expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

function sources(dir: string, out: string[]): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) sources(path, out);
    else if (name.endsWith(".ts") && !name.endsWith(".test.ts") && name !== "conformance.ts") out.push(path);
  }
  return out;
}

// One backend is compiled per target: Metal files with `platform.macos.ts` for Darwin, Vulkan
// files with `platform.android.ts` for Android, Direct3D 12 files with `platform.windows.ts` for Windows, and `platform.ts` for anything else. Names must
// be unique within the files of each target, not across targets.
function targetSources(target: "macos" | "android" | "windows" | "other"): string[] {
  const all = sources(import.meta.dir, []);
  const out: string[] = [];
  for (const file of all) {
    if (file.indexOf("/metal/") >= 0 && target !== "macos") continue;
    if (file.indexOf("/vulkan/") >= 0 && target !== "android") continue;
    if (file.indexOf("/d3d12/") >= 0 && target !== "windows") continue;
    const variant = file.match(/\.(macos|android|windows)\.ts$/);
    if (variant !== null) {
      if (variant[1] !== target) continue;
      out.push(file);
      continue;
    }
    // A base file is replaced by its variant for the target when one exists.
    const replaced = target !== "other" && all.indexOf(file.replace(/\.ts$/, "." + target + ".ts")) >= 0;
    if (!replaced) out.push(file);
  }
  return out;
}

test("top-level names are unique across the files compiled for each target", () => {
  const dupes: string[] = [];
  for (const target of ["macos", "android", "windows", "other"] as const) {
    const seen = new Map<string, string>();
    for (const file of targetSources(target)) {
      const text = readFileSync(file, "utf8");
      for (const m of text.matchAll(/^(?:export )?(?:async )?(?:function|const|let|class) ([A-Za-z_][A-Za-z0-9_]*)/gm)) {
        const name = m[1]!;
        const previous = seen.get(name);
        if (previous !== undefined && previous !== file) dupes.push(target + " " + name + ": " + previous + " and " + file);
        seen.set(name, file);
      }
    }
  }
  expect(dupes).toEqual([]);
});

test("no casts through unknown and no `implements` in compiled sources (ntsc Strong mode)", () => {
  const bad: string[] = [];
  for (const file of sources(import.meta.dir, [])) {
    const text = readFileSync(file, "utf8").split("\n");
    text.forEach((line, i) => {
      const code = line.split("//")[0]!;
      if (/\bas unknown\b/.test(code) || /\bimplements\b/.test(code)) bad.push(file + ":" + (i + 1));
    });
  }
  expect(bad).toEqual([]);
});

// The same flat top level spans every package compiled into one program (the UI example
// compiles the CSS package, the compiler's runtimes and this one together).
test("top-level names do not collide with other packages or the compiler runtimes", () => {
  const packagesDir = join(import.meta.dir, "../..");
  const mine = ["native-webgpu", "ts-native-ui-gpu"];
  const pattern = /^(?:export )?(?:async )?(?:function|const|let|class) ([A-Za-z_][A-Za-z0-9_]*)/gm;
  const collect = (dir: string, into: Map<string, string>): void => {
    if (!existsSync(dir)) return;
    for (const name of readdirSync(dir)) {
      if (name === "node_modules") continue;
      const path = join(dir, name);
      if (statSync(path).isDirectory()) collect(path, into);
      else if (name.endsWith(".ts") && !name.endsWith(".test.ts") && !name.endsWith(".d.ts") && name !== "conformance.ts" && name !== "reference.ts" && name !== "corpus.ts" && name !== "diff-corpus.ts" && name !== "scenes.ts") {
        for (const m of readFileSync(path, "utf8").matchAll(pattern)) into.set(m[1]!, path);
      }
    }
  };
  const ours = new Map<string, string>();
  for (const p of mine) collect(join(packagesDir, p, "src"), ours);
  const theirs = new Map<string, string>();
  for (const p of readdirSync(packagesDir)) {
    if (mine.indexOf(p) >= 0 || p === "ts-native-asm") continue;
    if (p === "ts-native-compiler") {
      collect(join(packagesDir, p, "src/runtime"), theirs);
      // Only what is woven into a program: the rest of a feature runs inside the compiler.
      const features = join(packagesDir, p, "src/features");
      for (const feature of readdirSync(features)) {
        const runtime = join(features, feature, "runtime");
        if (existsSync(runtime)) collect(runtime, theirs);
      }
    } else {
      collect(join(packagesDir, p, "src"), theirs);
    }
  }
  const collisions: string[] = [];
  for (const [name, file] of ours) {
    const other = theirs.get(name);
    if (other === undefined) continue;
    collisions.push(name + ": " + file + " and " + other);
  }
  expect(collisions).toEqual([]);
});
