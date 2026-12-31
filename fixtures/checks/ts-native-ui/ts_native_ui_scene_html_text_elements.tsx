import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { signal } from "@meedwire/ts-native-ui";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// The elements of text and the values of CSS that came with them, compiled. The numbers are of Chrome; `fixtures/screens/html-elements`,
// `html-quotes`, `html-fieldset` and `css-values` compare the whole page.
describeScene("Elements that are born with a style", scene => {
  scene.env({ platform: "macos", viewport: { width: 360, height: 420, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(`
    #page { width: 360px; height: 420px; padding: 0; background: #ffffff; font-size: 16px; }
    #set { margin: 0; }
    #menu { margin: 0; }
    .row { width: 100px; height: 10px; }
  `);
  const wrapped = signal(false);
  scene.root(() => (
    <div id="page">
      <fieldset id="set"><div className="row" /></fieldset>
      <menu id="menu"><li className="row" /></menu>
      <p>{wrapped.get() ? <q id="said">1</q> : <span id="said">1</span>}</p>
      <div className="row" onClick={() => { wrapped.set(!wrapped.get()); }} />
    </div>
  ));
  // A border of 2px and 0.35em 0.75em 0.625em of padding around the row.
  scene.expectLayout("#set").toMatchBox({ x: 0, y: 0, width: 360, height: 29.59 });
  scene.expectLayout("#menu").toMatchBox({ x: 0, y: 29.59, width: 360, height: 10 });
});

describeScene("Values of CSS", scene => {
  scene.env({ platform: "macos", viewport: { width: 360, height: 420, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(`
    #page { width: 360px; height: 420px; font-size: 16px; background: #ffffff; }
    div { height: 12px; }
    #ex { width: 20ex; }
    #root { width: calc(sqrt(16) * 20px); }
    #sine { width: calc(sin(30deg) * 200px + cos(0) * 10px); }
    #moved { width: 40px; transform: translate3d(30px, 2px, 0); }
    #dir { width: 10px; }
    #dir:dir(ltr) { width: 150px; }
    #other { width: 10px; }
    #other:dir(rtl) { width: 150px; }
    #picture { width: 120px; height: 40px; background: linear-gradient(#ee3333, #ee3333) no-repeat; background-size: 30px 10px; background-position-x: right 10px; }
  `);
  scene.root(() => (
    <div id="page">
      <div id="ex" />
      <div id="root" />
      <div id="sine" />
      <div id="moved" />
      <div id="dir" />
      <div id="other" />
      <div id="picture" />
    </div>
  ));
  scene.expectLayout("#ex").toMatchBox({ x: 0, y: 0, width: 169.06, height: 12 });
  scene.expectLayout("#root").toMatchBox({ x: 0, y: 12, width: 80, height: 12 });
  scene.expectLayout("#sine").toMatchBox({ x: 0, y: 24, width: 110, height: 12 });
  scene.expectLayout("#dir").toMatchBox({ x: 0, y: 48, width: 150, height: 12 });
  scene.expectLayout("#other").toMatchBox({ x: 0, y: 60, width: 10, height: 12 });
  scene.expectPixel(85, 77).toBeColor("#ee3333");
  scene.expectPixel(115, 77).toBeColor("#ffffff");
});

const wide = signal(false);

describeScene("Justified text", scene => {
  scene.env({ platform: "macos", viewport: { width: 240, height: 200, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(`
    #page { width: 240px; height: 200px; font-size: 16px; line-height: 20px; background: #ffffff; }
    p { margin: 0; width: 200px; }
    #justified { text-align: justify; }
    .wider { width: 240px; }
  `);
  scene.root(() => (
    <div id="page">
      <p id="justified">The quick <span id="word">brown fox</span> jumps over the lazy dog and runs.</p>
      <p id="side" className={wide.get() ? "wider" : ""} onClick={() => wide.set(true)}>Aside</p>
    </div>
  ));
  // The spaces of the first line were widened: the words start further right than in a left-aligned line.
  scene.expectLayout("#word").toMatchBox({ x: 76.953, y: -1, width: 72.781, height: 21 });
  // A change somewhere else costs the same as beside a block that is not justified: 6 nodes written and 3 boxes arranged.
  scene.action("widen the other block", action => {
    action.click("#side");
    action.expectWorkToRespect({ written: 6, arranged: 3 });
  });
});

let heard: string[] = [];
function expectHeard(expected: string): void {
  const got = heard.join(" ");
  heard = [];
  if (got !== expected) throw new Error("expected [" + expected + "], got [" + got + "]");
}
// What a person sees as ArrowUp and ArrowDown.
const UP = 11, DOWN = 12;

describeScene("Arrows in a number field", scene => {
  scene.env({ platform: "macos", viewport: { width: 240, height: 200, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css("input { display: block; width: 200px; height: 30px; }");
  scene.root(() => (
    <div id="page">
      <input id="stepped" type="number" min={2} max={10} step={3} defaultValue="4" onInput={event => heard.push("input:" + event.value)} onChange={event => heard.push("change:" + event.value)} />
      <input id="tenths" type="number" step={0.1} defaultValue="0.2" onInput={event => heard.push(event.value ?? "")} />
      <input id="empty" type="number" onInput={event => heard.push(event.value ?? "")} />
      <input id="held" type="number" readOnly defaultValue="5" onInput={event => heard.push(event.value ?? "")} />
    </div>
  ));
  scene.action("the steps start at min and stop at what fits under max", action => {
    action.click("#stepped");
    heard = [];
    action.key(UP);
    expectHeard("input:5 change:5");
    action.key(UP);
    action.key(UP);
    expectHeard("input:8 change:8");
    action.key(DOWN);
    action.key(DOWN);
    action.key(DOWN);
    expectHeard("input:5 change:5 input:2 change:2");
  });
  scene.action("parts of one do not pile up, an empty field starts at zero and a read only one stays", action => {
    action.click("#tenths");
    action.key(UP);
    action.key(UP);
    action.key(UP);
    expectHeard("0.3 0.4 0.5");
    action.click("#empty");
    action.key(DOWN);
    expectHeard("-1");
    action.click("#held");
    action.key(UP);
    expectHeard("");
  });
});

console.log("TS_NATIVE_UI_SCENE_HTML_TEXT_ELEMENTS_DONE");
