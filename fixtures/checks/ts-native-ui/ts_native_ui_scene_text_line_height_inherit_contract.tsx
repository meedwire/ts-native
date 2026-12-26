import { console } from "native:console";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// Oraculo: Chrome/macOS com a mesma TTF (Roboto). Pai 16px; filho 32px.
//   line-height: 1.5 (numero) herda o MULTIPLICADOR  -> filho 1.5 x 32 = 48
//   line-height: 24px / 1.5em / 150% herdam o PX      -> filho 24
//   line-height: normal herda `normal` (face)          -> filho 43; pai 16px = 21
const lineHeightInheritHtml =
  "<div id=\"screen\">" +
  "<div id=\"num\"><div id=\"num-child\">Hg</div></div>" +
  "<div id=\"px\"><div id=\"px-child\">Hg</div></div>" +
  "<div id=\"em\"><div id=\"em-child\">Hg</div></div>" +
  "<div id=\"pct\"><div id=\"pct-child\">Hg</div></div>" +
  "<div id=\"nrm\"><div id=\"nrm-child\">Hg</div></div>" +
  "<div id=\"nrm-self\">Hg</div>" +
  "</div>";

const lineHeightInheritCss =
  "#screen { display: block; width: 400px; font-family: sans-serif; font-size: 16px; } " +
  "#num { line-height: 1.5; } #px { line-height: 24px; } #em { line-height: 1.5em; } #pct { line-height: 150%; } " +
  "#num-child, #px-child, #em-child, #pct-child, #nrm-child { font-size: 32px; }";

describeScene("TextLineHeightInheritContract", scene => {
  scene.env({ platform: "android", viewport: { width: 400, height: 400, density: 1 }, backend: "software-reference", inset: 0, tolerance: 0 });
  scene.html(lineHeightInheritHtml);
  scene.css(lineHeightInheritCss);

  scene.expectLayout("#num-child").toMatchBox({ x: 0, y: 0, width: 400, height: 48 });
  scene.expectLayout("#px-child").toMatchBox({ x: 0, y: 48, width: 400, height: 24 });
  scene.expectLayout("#em-child").toMatchBox({ x: 0, y: 72, width: 400, height: 24 });
  scene.expectLayout("#pct-child").toMatchBox({ x: 0, y: 96, width: 400, height: 24 });
  scene.expectLayout("#nrm-child").toMatchBox({ x: 0, y: 120, width: 400, height: 43 });
  scene.expectLayout("#nrm-self").toMatchBox({ x: 0, y: 163, width: 400, height: 21 });
});

console.log("TS_NATIVE_UI_SCENE_TEXT_LINE_HEIGHT_INHERIT_CONTRACT_DONE");
