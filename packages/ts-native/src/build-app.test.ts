import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { appBuildOf } from "./build-app.ts";
import type { AppBuild } from "@meedwire/ts-native-ui-app/hosts";
import { readManifest, type Platform } from "./project.ts";

const root = mkdtempSync(join(tmpdir(), "ts-native-manifest-"));
afterAll(() => rmSync(root, { recursive: true, force: true }));

test("the manifest says how a system presents the app", async () => {
  const about = { name: "demo", template: "app", entry: "ui.tsx", platforms: ["macos"], title: "My demo", id: "com.example.demo", version: "2.1.0", icon: "icon.png", scheme: "demo" };
  const write = (changes: object): Promise<number> => Bun.write(join(root, "ts-native.json"), JSON.stringify({ ...about, ...changes }));
  await Promise.all([Bun.write(join(root, "ui.tsx"), ""), Bun.write(join(root, "icon.png"), ""), write({})]);
  const app = (): object => appBuildOf({ root, manifest: readManifest(root) }, "macos", { optLevel: "O0" });
  expect(app()).toMatchObject({ name: "My demo", id: "com.example.demo", version: "2.1.0", icon: resolve(root, "icon.png"), scheme: "demo" });
  for (const wrong of [{ id: "demo" }, { id: "com.my-app" }, { version: "one" }, { icon: "none.png" }, { scheme: "https" }, { scheme: "My App" }, { scheme: 1 }]) {
    await write(wrong);
    expect(app).toThrow(/ts-native\.json/);
  }
});

test("the permissions of an Android app are of its manifest, and a wrong one is refused by name", async () => {
  const project = { name: "demo", template: "app", entry: "ui.tsx", platforms: ["android"] };
  const write = (changes: object): Promise<number> => Bun.write(join(root, "ts-native.json"), JSON.stringify({ ...project, ...changes }));
  const app = (): AppBuild => appBuildOf({ root, manifest: readManifest(root) }, "android", { optLevel: "O0" });
  await Promise.all([Bun.write(join(root, "ui.tsx"), ""), write({})]);
  expect(app().android).toBeUndefined();
  await write({ android: { permissions: ["android.permission.CAMERA", "android.permission.INTERNET"] } });
  expect(app().android).toEqual({ permissions: ["android.permission.CAMERA", "android.permission.INTERNET"] });
  for (const [wrong, said] of [
    [{ android: { permissions: ["android.permission.CAMRA"] } }, /ts-native\.json: "android\.permissions".*"android\.permission\.CAMRA"/],
    [{ android: { permissions: ["camera"] } }, /"camera".*"android\.permission\.CAMERA"/],
    [{ android: { permissions: "android.permission.CAMERA" } }, /"android\.permissions" deve ser uma lista/],
    [{ android: { permissions: [1] } }, /"android\.permissions"/],
    [{ android: { permission: [] } }, /"android\.permission".*"permissions"/],
    [{ android: [] }, /"android" deve ser um objeto/],
    [{ android: null }, /"android" deve ser um objeto/],
    [{ andriod: { permissions: [] } }, /"andriod"/],
    [{ template: "lib", entry: "main.ts", android: { permissions: [] } }, /"android".*app/],
  ] as const) {
    await write(wrong);
    expect(app, JSON.stringify(wrong)).toThrow(said);
  }
});

test("each system may have an icon of its own, and the others use the default", async () => {
  const project = { name: "demo", template: "app", entry: "ui.tsx", platforms: ["macos", "windows"] };
  const write = (icon: unknown): Promise<number> => Bun.write(join(root, "ts-native.json"), JSON.stringify({ ...project, icon }));
  const iconOn = (platform: Platform): string | undefined => appBuildOf({ root, manifest: readManifest(root) }, platform, { optLevel: "O0" }).icon;
  await Promise.all(["ui.tsx", "all.png", "win.png"].map((file) => Bun.write(join(root, file), "")));
  await write({ default: "all.png", windows: "win.png" });
  expect((["windows", "macos", "android", "ios"] as const).map(iconOn)).toEqual(["win.png", "all.png", "all.png", "all.png"].map((file) => resolve(root, file)));
  await write({ windows: "win.png" });
  expect(iconOn("windows")).toBe(resolve(root, "win.png"));
  expect(() => iconOn("macos")).toThrow('o "icon" do ts-native.json nao tem imagem para macos: acrescente "macos", ou "default" para todos os que faltam');
  for (const [wrong, said] of [[{}, /"icon" esta vazio/], [[], /"icon" deve ser um texto, ou um por sistema/], [1, /"icon" deve ser um texto/], [{ window: "win.png" }, /"icon\.window".*"windows"/], [{ macos: 1 }, /"icon\.macos" deve ser um texto/]] as const) {
    await write(wrong);
    expect(() => iconOn("macos"), JSON.stringify(wrong)).toThrow(said);
  }
});
