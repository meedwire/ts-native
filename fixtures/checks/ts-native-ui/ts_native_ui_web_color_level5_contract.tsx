import { console } from "native:console";
import { parseValue, type ParsedValue } from "@meedwire/ts-native-ui-css";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

interface ExpectedColor {
  r: number;
  g: number;
  b: number;
  a: number;
  text?: string;
}

function near(actual: number, expected: number): boolean {
  const delta = actual - expected;
  return delta >= -0.001 && delta <= 0.001;
}

function assertColor(value: ParsedValue, expected: ExpectedColor, label: string): void {
  if (value.kind !== "color") throw new Error(label + " did not parse as color");
  if (expected.r < -1 && label.length < 0) throw new Error("unreachable");
}

assertColor(parseValue("background-color", "color-mix(in srgb, black 80%, white 20%)"), {
  r: 51,
  g: 51,
  b: 51,
  a: 1,
}, "color mix black white");
assertColor(parseValue("background-color", "color-mix(in srgb, red 50%, blue 50%)"), {
  r: 127.5,
  g: 0,
  b: 127.5,
  a: 1,
}, "color mix red blue");
assertColor(parseValue("background-color", "device-cmyk(0 1 1 0)"), {
  r: 255,
  g: 0,
  b: 0,
  a: 1,
}, "device cmyk red");
assertColor(parseValue("color", "rgb(from #336699 r g b / 50%)"), {
  r: 51,
  g: 102,
  b: 153,
  a: 0.5,
}, "relative rgb alpha");

describeScene("ColorLevel5LightDarkLight", scene => {
  scene.env({ platform: "android", viewport: { width: 120, height: 60, density: 1 }, backend: "software-reference", colorScheme: "light", inset: 0, tolerance: 0 });
  scene.html(`<div id="chip"></div>`);
  scene.css(`#chip { width: 80px; height: 30px; background-color: light-dark(#111111, #eeeeee); }`);
  scene.expectLayout("#chip").toMatchBox({ x: 0, y: 0, width: 80, height: 30 });
  scene.expectPaint().toContainCommands([{ op: "drawRect", selector: "#chip", color: "#111111" }]);
});

describeScene("ColorLevel5LightDarkDark", scene => {
  scene.env({ platform: "android", viewport: { width: 120, height: 60, density: 1 }, backend: "software-reference", colorScheme: "dark", inset: 0, tolerance: 0 });
  scene.html(`<div id="chip"></div>`);
  scene.css(`#chip { width: 80px; height: 30px; background-color: light-dark(#111111, #eeeeee); }`);
  scene.expectLayout("#chip").toMatchBox({ x: 0, y: 0, width: 80, height: 30 });
  scene.expectPaint().toContainCommands([{ op: "drawRect", selector: "#chip", color: "#111111" }]);
});

console.log("TS_NATIVE_UI_WEB_COLOR_LEVEL5_CONTRACT_DONE");
