import { expect, test } from "bun:test";
import { checkScheme, plistUrlTypes } from "./app-links.ts";

test("the scheme of an app goes in the Info.plist", () => {
  expect(plistUrlTypes("com.company.app", "myapp")).toContain("<key>CFBundleURLSchemes</key><array><string>myapp</string></array>");
  expect(plistUrlTypes("com.company.app", undefined)).toBe("");
});

test("a scheme of the system, or one that is not a scheme, is refused", () => {
  for (const bad of ["https", "file", "My App", "a_b", "1app", "x\"><y"]) expect(() => checkScheme(bad)).toThrow();
});
