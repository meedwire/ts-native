// Seletores de atributo, estado que vem de atributo, `:is()`/`:where()`/`:not()`, lista invalida, `@media` e `@supports`, e o estado de um elemento
// que muda OUTRO (`.card:hover .tip`, `:focus-within`). Os valores vem da especificidade e da ordem de origem do W3C.
import { console } from "native:console";
import type { UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

const SHEET = `
  input { width: 200px; height: 30px; border: 0; padding: 0; background-color: #ffffff; }
  input[type=text] { background-color: #aa0001; }
  input[type="PASSWORD" i] { background-color: #aa0002; }
  .f[disabled] { background-color: #aa0003; }
  input:placeholder-shown { background-color: #aa0004; }
  div { height: 20px; }
  #root { height: 400px; }
  .x { background-color: #ffffff; }
  :is(.x, .y):not(.z) { background-color: #bb0001; }
  :where(.x) { background-color: #bb0002; }
  .plain { background-color: #cccccc; }
  .plain, .x:nope { background-color: #ff0000; }
  .box { background-color: #111111; }
  @media (min-width: 600px) { .box { background-color: #222222; } }
  @media (max-width: 599.98px) and (orientation: portrait) { .box { background-color: #333333; } }
  @media print { .box { background-color: #555555; } }
  @unknown-rule foo { .box { background-color: #666666; } }
  @supports (display: flex) { .sup { background-color: #777777; } }
  @supports (nao-existe-xyz: 1) { .sup { background-color: #888888; } }
  .card { background-color: #101010; }
  .card:hover .tip { background-color: #00aa00; }
  .form { height: 30px; background-color: #202020; }
  .form:focus-within { background-color: #0000aa; }
`;
function Page(): UINode {
  return (
    <div id="root">
      <input id="hint" className="f" type="text" placeholder="Email" />
      <input id="dead" className="f" type="password" disabled={true} />
      <div id="is" className="x"></div>
      <div id="plain" className="plain"></div>
      <div id="box" className="box"></div>
      <div id="sup" className="sup"></div>
      <div id="card" className="card"><div id="tip" className="tip"></div></div>
      <div id="form" className="form"><input id="field" type="search" /></div>
    </div>
  );
}
function medium(name: string, width: number, height: number, color: string): void {
  describeScene(name, scene => {
    scene.env({ viewport: { width, height, density: 1 } });
    scene.css(SHEET);
    scene.root(() => <Page />);
    scene.expectComputedStyle("#box").toMatch({ backgroundColor: color });
  });
}

describeScene("Selectors", scene => {
  scene.env({ viewport: { width: 320, height: 640, density: 1 } });
  scene.css(SHEET);
  scene.root(() => <Page />);
  scene.expectComputedStyle("#hint").toMatch({ backgroundColor: "#aa0004" });
  scene.expectComputedStyle("#dead").toMatch({ backgroundColor: "#aa0003" });
  scene.expectComputedStyle("#is").toMatch({ backgroundColor: "#bb0001" });
  scene.expectComputedStyle("#plain").toMatch({ backgroundColor: "#cccccc" });
  scene.expectComputedStyle("#sup").toMatch({ backgroundColor: "#777777" });
  scene.action("the hover of one element styles another", action => {
    action.hover("#card");
    action.expectComputedStyle("#tip").toMatch({ backgroundColor: "#00aa00" });
    action.hover("#box");
    action.expectPaint().toContainCommands([{ op: "drawRect", selector: "#card", color: "#101010" }]);
  });
  scene.action("the focus inside styles what is around", action => {
    action.click("#field");
    action.expectComputedStyle("#form").toMatch({ backgroundColor: "#0000aa" });
    action.click("#box");
    action.expectComputedStyle("#form").toMatch({ backgroundColor: "#202020" });
  });
});
medium("Portrait", 320, 640, "#333333");
medium("Wide", 800, 400, "#222222");
medium("Between", 500, 300, "#111111");

const SCHEME = `
  .box { width: 40px; height: 40px; background-color: #ffffff; }
  @media (prefers-color-scheme: light) { .box { border: 1px solid #0000ff; } }
  @media (prefers-color-scheme: dark) { .box { background-color: #101010; width: 60px; } }
`;
function schemed(name: string, colorScheme: "light" | "dark" | undefined, color: string): void {
  describeScene(name, scene => {
    scene.env({ viewport: { width: 320, height: 640, density: 1 }, colorScheme });
    scene.css(SCHEME);
    scene.root(() => <div id="box" className="box"></div>);
    scene.expectComputedStyle("#box").toMatch({ backgroundColor: color });
    scene.action("the person changes to dark", action => {
      action.colorScheme("dark");
      action.expectComputedStyle("#box").toMatch({ backgroundColor: "#101010" });
      action.expectPaint().toContainCommands([{ op: "drawRect", selector: "#box", color: "#101010" }]);
    });
    scene.action("and back to light", action => {
      action.colorScheme("light");
      action.expectComputedStyle("#box").toMatch({ backgroundColor: "#ffffff" });
    });
  });
}
schemed("Scheme not said", undefined, "#ffffff");
schemed("Light", "light", "#ffffff");
schemed("Dark", "dark", "#101010");

console.log("TS_NATIVE_UI_SCENE_SELECTORS_MEDIA_DONE");
