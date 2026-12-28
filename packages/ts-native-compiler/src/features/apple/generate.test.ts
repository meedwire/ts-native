import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileToAssembly } from "../../index.ts";
import { generateApple, memberName } from "./generate.ts";
import { appleSdk, readFramework } from "./sdk.ts";

const place = mkdtempSync(join(tmpdir(), "ts-native-apple-test-"));
afterAll(() => rmSync(place, { recursive: true, force: true }));
let made = 0;
function errorsOf(source: string, platform: "darwin" | "android" = "darwin"): string {
  const entry = join(place, `case${made += 1}.ts`);
  writeFileSync(entry, source);
  return compileToAssembly({ entry, platform, diagnosticsOnly: true }).diagnostics.filter((one) => one.severity === "error").map((one) => one.message).join("\n");
}

test("the parts of a selector make one name", () => {
  expect(memberName("setString:forType:")).toBe("setStringForType");
  expect(memberName("clearContents")).toBe("clearContents");
});

describe.skipIf(process.platform !== "darwin")("apple:", () => {
  test("only what the program names is written", () => {
    const index = readFramework(appleSdk("darwin"), "AppKit");
    if (index === null) throw new Error("AppKit is not there");
    const { classes, modules } = generateApple({ index, frameworks: ["AppKit"], words: new Set(["NSPasteboard", "clearContents"]), classesPath: "/all.ts" });
    expect(modules.get("AppKit")).toBe('export { NSPasteboard } from "/all.ts";\n');
    expect([...classes.matchAll(/^export class (\w+)/gm)].map((one) => one[1])).toEqual(["NSObject", "NSPasteboard"]);
    expect(classes).toContain("clearContents(): number");
    expect(classes).not.toContain("setString");
  }, 120000);

  test("a constant that the header writes as a number is that number", () => {
    const constants = readFramework(appleSdk("darwin"), "AppKit")?.constants;
    expect([constants?.NSModalResponseOK?.value, constants?.NSModalResponseCancel?.value, constants?.NSModalResponseStop?.value]).toEqual([1, 0, -1000]);
    expect(errorsOf('import { NSModalResponseOK, NSOpenPanel } from "apple:AppKit";\nexport const isOk = NSOpenPanel.openPanel().runModal() === NSModalResponseOK;\n')).toBe("");
  }, 120000);

  test("a framework with no header of all of it is imported by header, and its text of a #define is a constant", () => {
    const keys = readFramework(appleSdk("darwin"), "IOKit/ps/IOPSKeys")?.constants;
    expect(keys?.kIOPSCurrentCapacityKey).toEqual({ framework: "IOKit/ps/IOPSKeys", value: "Current Capacity", isMacro: true });
    expect(errorsOf('import { IOPSCopyPowerSourcesInfo } from "apple:IOKit/ps/IOPowerSources";\nimport { kIOPSMaxCapacityKey } from "apple:IOKit/ps/IOPSKeys";\nexport const key: "Max Capacity" = kIOPSMaxCapacityKey;\nIOPSCopyPowerSourcesInfo();\n')).toBe("");
    expect(errorsOf('import { IOPSCopyPowerSourcesInfo } from "apple:IOKit";\nIOPSCopyPowerSourcesInfo();\n')).toContain("import one of its headers");
  }, 120000);

  test("an argument of another class, a wrong name and a forgotten null do not compile", () => {
    const board = 'import { NSPasteboard } from "apple:AppKit";\nimport { NSURL } from "apple:Foundation";\nconst board = NSPasteboard.generalPasteboard;\n';
    expect(errorsOf(`${board}board.clearContents();\nNSURL.URLWithString("a:b")?.host;\n`)).toBe("");
    expect(errorsOf(`${board}board.setStringForType(1, "a");\n`)).toContain("'number' is not assignable to parameter of type 'string'");
    expect(errorsOf(`${board}board.isEqual(5);\n`)).toContain("'5' is not assignable to parameter of type 'string | Uint8Array");
    expect(errorsOf(`${board}board.clearContent();\n`)).toContain("Property 'clearContent' does not exist");
    expect(errorsOf(`${board}const text: string = board.stringForType("a");\ntext.length;\n`)).toContain("'null' is not assignable");
    expect(errorsOf(`${board}new NSPasteboard(5);\n`)).toContain("protected");
    expect(errorsOf(`${board}const url: NSURL = board;\nurl.host;\n`)).toContain("missing the following properties from type 'NSURL'");
    expect(errorsOf('import { NSNothing } from "apple:AppKit";\nNSNothing.x;\n')).toContain("import não resolvido: NSNothing");
  }, 240000);

  test("a function where the system calls the program has the types of what it gets and answers", () => {
    const list = 'import { NSMutableArray, NSXMLParserDelegate } from "apple:Foundation";\nimport { NSButton, NSWindowDelegate } from "apple:AppKit";\nconst list = NSMutableArray.array();\n';
    expect(errorsOf(`${list}list.sortUsingComparator((a, b) => a.isEqual(b) ? 0 : 1);\nNSButton.new().onAction(() => {});\n`)).toBe("");
    expect(errorsOf(`${list}list.sortUsingComparator((a, b) => "first");\n`)).toContain("'string' is not assignable to type 'number'");
    expect(errorsOf(`${list}NSWindowDelegate.implement({ windowShouldClose: () => 1 });\n`)).toContain("'number' is not assignable to type 'boolean'");
    expect(errorsOf(`${list}NSXMLParserDelegate.implement({ parserFound: () => {} });\n`)).toContain("'parserFound' does not exist");
  }, 240000);

  test("a class of the system has methods of the program, with the types of its own", () => {
    const view = 'import { NSTextInputClient, NSView } from "apple:AppKit";\nimport { NSFilePresenter, NSOperationQueue, NSTimer } from "apple:Foundation";\n';
    expect(errorsOf(`${view}NSView.implement({ isFlipped: () => true, intrinsicContentSize: (base) => base(), mouseDown: (event, base) => { if (event.clickCount > 1) base(); } });\n`)).toBe("");
    expect(errorsOf(`${view}NSView.implement({ isFlipped: () => 1 });\n`)).toContain("'number' is not assignable to type 'boolean'");
    expect(errorsOf(`${view}NSView.implement({ mouseDawn: () => {} });\n`)).toContain("'mouseDawn' does not exist");
    expect(errorsOf(`${view}NSView.implement({}, NSFilePresenter.conform({ presentedItemURL: () => null }));\n`)).toContain("'presentedItemOperationQueue' is missing");
    expect(errorsOf(`${view}NSView.implement({}, NSFilePresenter.conform({ presentedItemURL: () => null, presentedItemOperationQueue: () => NSOperationQueue.new() }));\n`)).toBe("");
    expect(errorsOf(`${view}NSTimer.timerWithTimeIntervalTargetSelectorUserInfoRepeats(1, () => {}, null, false).invalidate();\n`)).toBe("");
    // Named as one that makes a copy, and answers nothing.
    expect(errorsOf('import { NSText } from "apple:AppKit";\nNSText.implement({ copy: (_sender, base) => base() });\n')).toBe("");
  }, 240000);

  test("only who writes `Class.implement` pays for it", () => {
    const index = readFramework(appleSdk("darwin"), "AppKit");
    if (index === null) throw new Error("AppKit is not there");
    const written = (...words: string[]): string => generateApple({ index, frameworks: ["AppKit"], words: new Set(["NSView", "implement", "isFlipped", ...words]), classesPath: "/all.ts" }).classes;
    expect(written()).not.toContain("NSView_Does");
    expect(written("NSView.implement")).toContain("isFlipped?: (base: () => boolean) => boolean");
  }, 120000);

  test("another system, and a framework that does not exist, are errors", () => {
    expect(errorsOf('import { NSURL } from "apple:Foundation";\nNSURL.new();\n', "android")).toContain("this program is for android");
    expect(errorsOf('import { A } from "apple:Nowhere";\nA.new();\n')).toContain("has no framework of this name");
  }, 120000);
});
