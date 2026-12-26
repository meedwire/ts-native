import { afterAll, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { appBuildOf } from "./build-app.ts";
import { ejectHost } from "./eject.ts";
import { androidActivity, androidHost, macHost } from "@meedwire/ts-native-ui-app/hosts";
import { readManifest, writeManifest, type ProjectContext, type ProjectManifest } from "./project.ts";

const roots: string[] = [];
afterAll(() => { for (const root of roots) rmSync(root, { recursive: true, force: true }); });

function scratchProject(): ProjectContext {
  const root = mkdtempSync(join(tmpdir(), "ts-native-eject-"));
  roots.push(root);
  const manifest: ProjectManifest = { name: "Demo-eject", template: "app", entry: "ui.tsx", platforms: ["macos", "android"], android: { permissions: ["android.permission.CAMERA", "android.permission.VIBRATE"] } };
  writeManifest(root, manifest);
  Bun.write(join(root, "ui.tsx"), "");
  return { root, manifest };
}

test("sem eject o host e o do compilador; depois dele, a copia do projeto", () => {
  const ctx = scratchProject(), options = { optLevel: "O0" } as const;
  expect(appBuildOf(ctx, "macos", options).host).toBeUndefined();
  const dir = ejectHost(ctx, "macos");
  expect(readFileSync(resolve(dir, "main.swift"), "utf8")).toBe(readFileSync(resolve(macHost(), "main.swift"), "utf8"));
  expect(appBuildOf(ctx, "macos", options).host).toBe(dir);
  expect(() => ejectHost(ctx, "macos")).toThrow(/ja existe/);
});

test("android: a copia sabe qual e o app e constroi sozinha", () => {
  const ctx = scratchProject(), dir = ejectHost(ctx, "android"), given = readFileSync(resolve(dir, "gradle.properties"), "utf8");
  for (const tool of ["ntuiCompiler", "ntuiFaces"]) expect(existsSync(resolve(dir, new RegExp(`^${tool}=(.+)$`, "m").exec(given)?.[1] ?? "nowhere"))).toBe(true);
  expect(given).toContain("ntuiEntry=../ui.tsx\nntuiAppId=dev.tsnative.demo_eject\nntuiAppName=Demo-eject\nntuiPermissions=android.permission.CAMERA,android.permission.VIBRATE\n");
  expect(readFileSync(resolve(dir, "app/build.gradle.kts"), "utf8")).toBe(readFileSync(resolve(androidHost(), "app/build.gradle.kts"), "utf8"));
  expect(androidActivity(dir)).toBe("dev.nativets.ui.MainActivity");
  expect(existsSync(resolve(dir, "gradle/wrapper/gradle-wrapper.jar"))).toBe(true);
  expect(statSync(resolve(dir, "gradlew")).mode & 0o111).toBeGreaterThan(0);
  for (const left of ["local.properties", ".gradle", "app/build", "app/.cxx"]) expect(existsSync(resolve(dir, left))).toBe(false);
});

test("windows nao tem host para copiar", () => { expect(() => ejectHost(scratchProject(), "windows")).toThrow(/nao tem host/); });
test("macos: a barra de menus e a assinatura do manifesto chegam ao host, e um pedido pela metade e recusado", () => {
  const ctx = scratchProject(), menuBar = { symbol: "lock.shield", width: 380, height: 600 };
  writeManifest(ctx.root, { ...ctx.manifest, macos: { menuBar, sign: "Someone" } });
  expect(appBuildOf({ ...ctx, manifest: readManifest(ctx.root) }, "macos", { optLevel: "O0" }).mac).toEqual({ menuBar, sign: "Someone" });
  writeManifest(ctx.root, { ...ctx.manifest, macos: { menuBar: { ...menuBar, width: 0 } } });
  expect(() => readManifest(ctx.root)).toThrow(/menuBar/);
});
