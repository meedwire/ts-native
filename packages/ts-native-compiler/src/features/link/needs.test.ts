import { afterAll, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileToAssembly } from "../../index.ts";

const place = mkdtempSync(join(tmpdir(), "ts-native-needs-test-"));
afterAll(() => rmSync(place, { recursive: true, force: true }));
writeFileSync(join(place, "player.ts"), `import { whenExtended } from "native:link";
export abstract class Player { static readonly kind: string = ""; abstract play(): void; }
export abstract class Other { abstract stop(): void; }
whenExtended(Player, { androidPermissions: ["a.P"], androidServices: { "a.S": { "android:exported": "false" } } });
whenExtended(Player, { kind: "music" }, { androidServices: { "a.S": { "android:type": "music" } }, infoPlist: { Modes: ["audio"] } });
whenExtended(Player, { kind: "call" }, { androidServices: { "a.S": { "android:type": "call" } }, infoPlist: { Modes: ["voip"] } });
whenExtended(Other, { androidPermissions: ["a.Other"] });
`);
function compiled(name: string, source: string): ReturnType<typeof compileToAssembly> {
  const entry = join(place, `${name}.ts`);
  writeFileSync(entry, source);
  return compileToAssembly({ entry, platform: "android", arch: "arm64", artifactMode: "shared" });
}

test("an app has the needs of the classes that it extends, and of no other", () => {
  const none = compiled("none", 'import { Player } from "./player.ts";\nexport const known = Player.kind;\n');
  expect(none.success).toBe(true);
  expect([none.androidPermissions, none.androidServices, none.infoPlist]).toEqual([[], undefined, undefined]);
  const both = compiled("both", `import { Player } from "./player.ts";
class Song extends Player { static override readonly kind = "music"; play(): void {} }
class Radio extends Song {}
class Call extends Player { static override readonly kind = "call"; play(): void {} }
new Radio().play(); new Call().play();
`);
  expect(both.diagnostics.filter((one) => one.severity === "error")).toEqual([]);
  expect(both.androidPermissions).toEqual(["a.P"]);
  expect(both.androidServices).toEqual({ "a.S": { "android:exported": "false", "android:type": "music|call" } });
  expect(both.infoPlist).toEqual({ Modes: ["audio", "voip"] });
  expect(both.assembly).not.toContain("whenExtended");
}, 120_000);
