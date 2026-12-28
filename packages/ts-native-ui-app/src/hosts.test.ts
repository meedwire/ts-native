import { expect, test } from "bun:test";
import { chooseSimulator, iosCompile, iosPlace, iosPlist, macPlace } from "./hosts.ts";

const app = { entry: "/app/ui.tsx", out: "/app/dist/ios", name: "Tea & Co", id: "com.example.tea" };

test("iOS: what the bundle says of the app", () => {
  const plain = iosPlist(app), whole = iosPlist({ ...app, version: "2.1.0-beta", scheme: "tea", icon: "/app/icon.png", device: true });
  expect(plain).toContain("<key>CFBundleDisplayName</key><string>Tea &amp; Co</string>");
  expect(plain).toContain("<key>CFBundleShortVersionString</key><string>1.0.0</string>");
  for (const absent of ["CFBundleIcons", "CFBundleURLTypes"]) expect(plain).not.toContain(absent);
  // The system takes only numbers.
  expect(whole).toContain("<key>CFBundleShortVersionString</key><string>2.1.0</string>");
  expect(whole).toContain("<key>CFBundleURLSchemes</key><array><string>tea</string></array>");
  expect(whole).toContain("<string>icon60x60</string>");
  expect([plain.includes("iPhoneSimulator"), whole.includes("iPhoneOS")]).toEqual([true, true]);
});

test("iOS: the simulator and a phone are two targets", () => {
  expect(iosCompile(app)).toContain("--platform=ios-simulator");
  expect(iosCompile({ ...app, device: true })).toContain("--platform=ios");
});

test("iOS: the simulator that is on, the first iPhone, or the one that was asked", () => {
  const line = (name: string, last: string, state: string): string => `    ${name} (00000000-0000-0000-0000-00000000000${last}) (${state}) \n`;
  const off = "== Devices ==\n-- iOS 26.5 --\n" + line("iPad mini (A17 Pro)", "1", "Shutdown") + line("iPhone 17", "2", "Shutdown") + line("iPhone Air", "3", "Shutdown");
  expect(chooseSimulator(off, "")).toEndWith("2");
  expect(chooseSimulator(off + line("iPad (A16)", "4", "Booted"), "")).toEndWith("4");
  expect(chooseSimulator(off, "iPad mini (A17 Pro)")).toEndWith("1");
  expect(() => chooseSimulator(off, "iPhone 3G")).toThrow(/iPhone 3G/);
  expect(() => chooseSimulator("== Devices ==\n", "")).toThrow(/Xcode/);
});

// `wire.ts` is of both: it reads the port and the key in a file, which only a place with `kept` writes.
test("an app that changes while it runs has the file with its session, on macOS and on iOS", () => {
  const places = [macPlace(app, "/app", () => {}), iosPlace(app, "/app", () => {})];
  expect(places.map(({ platform, kept }) => [platform, kept?.folder])).toEqual([["darwin", "/app/dist/ios/.kept"], ["ios-simulator", "/app/dist/ios/.kept"]]);
  expect(places.map(({ kept }) => kept?.library[0])).toEqual(["/app/dist/ios/app.dylib", "/app/dist/ios/app.s"]);
});
