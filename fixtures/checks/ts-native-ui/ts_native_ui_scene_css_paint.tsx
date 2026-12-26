import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { signal } from "@meedwire/ts-native-ui";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// Values of CSS that are only seen in the pixels, compiled. The numbers are of Chrome; `fixtures/screens/css-paint` compares whole pages.
describeScene("BorderLines", scene => {
  scene.env({ platform: "macos", viewport: { width: 200, height: 100, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(`
    #page { display: flex; gap: 10px; width: 200px; height: 100px; background: #ffffff; }
    #page div { width: 10px; height: 20px; border: 6px double #dd2200; }
    #page #groove { border-style: groove; }
    #page #ridge { border-style: ridge; }
    #page #inset { border-style: inset; }
    #page #outset { border-style: outset; border-color: #000000; }
  `);
  scene.root(() => <div id="page"><div id="double" /><div id="groove" /><div id="ridge" /><div id="inset" /><div id="outset" /></div>);
  scene.expectPixel(11, 1).toBeColor("#dd2200");
  scene.expectPixel(11, 2).toBeColor("#ffffff");
  scene.expectPixel(11, 4).toBeColor("#dd2200");
  scene.expectPixel(43, 1).toBeColor("#891500");
  scene.expectPixel(43, 4).toBeColor("#ff2700");
  scene.expectPixel(75, 1).toBeColor("#ff2700");
  scene.expectPixel(75, 30).toBeColor("#891500");
  scene.expectPixel(107, 3).toBeColor("#891500");
  scene.expectPixel(107, 29).toBeColor("#ff2700");
  scene.expectPixel(139, 3).toBeColor("#a8a8a8");
  scene.expectPixel(139, 29).toBeColor("#545454");
});

// The baseline of each line is 21 px below its top.
describeScene("TextLines", scene => {
  scene.env({ platform: "macos", viewport: { width: 200, height: 200, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(`
    #page { width: 200px; height: 200px; background: #ffffff; font: 16px/30px Roboto, sans-serif; }
    #page div { text-decoration: underline #dd2200 3px; }
    #page #far { text-decoration-thickness: auto; text-underline-offset: 5px; }
    #page #dotted { text-decoration-style: dotted; }
    #page #wavy { text-decoration-style: wavy; }
    #page #over { padding-top: 20px; text-decoration: overline double #dd2200 2px; }
  `);
  scene.root(() => <div id="page"><div id="thick">Line it</div><div id="far">Line it</div><div id="dotted">Line it</div><div id="wavy">Line it</div><div id="over">Line it</div></div>);
  scene.expectPixel(3, 22).toBeColor("#ffffff");
  scene.expectPixel(3, 23).toBeColor("#dd2200");
  scene.expectPixel(3, 25).toBeColor("#dd2200");
  scene.expectPixel(3, 26).toBeColor("#ffffff");
  scene.expectPixel(3, 55).toBeColor("#ffffff");
  scene.expectPixel(3, 56).toBeColor("#dd2200");
  scene.expectPixel(1, 84).toBeColor("#dd2200");
  scene.expectPixel(4, 84).toBeColor("#ffffff");
  scene.expectPixel(7, 84).toBeColor("#dd2200");
  // A wave is 15 px long: down, and then up.
  scene.expectPixel(3, 120).toBeColor("#dd2200");
  scene.expectPixel(3, 116).toBeColor("#ffffff");
  scene.expectPixel(11, 114).toBeColor("#dd2200");
  scene.expectPixel(11, 118).toBeColor("#ffffff");
  scene.expectPixel(18, 120).toBeColor("#dd2200");
  scene.expectPixel(18, 116).toBeColor("#ffffff");
  scene.expectPixel(100, 120).toBeColor("#ffffff");
  scene.expectPixel(3, 139).toBeColor("#dd2200");
  scene.expectPixel(3, 141).toBeColor("#ffffff");
  scene.expectPixel(3, 143).toBeColor("#dd2200");
  scene.expectPixel(3, 144).toBeColor("#ffffff");
});

describeScene("Gradients", scene => {
  scene.env({ platform: "macos", viewport: { width: 200, height: 160, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(`
    #page { width: 200px; height: 160px; background: #ffffff; }
    #page div { width: 80px; height: 40px; }
    #stripes { background: repeating-linear-gradient(90deg, #dd2200 0 6px, #0022dd 6px 12px); }
    #rings { background: repeating-radial-gradient(circle at 40px 20px, #dd2200 0 5px, #0022dd 0 10px); }
    #pie { background: conic-gradient(#dd2200 25%, #00aa77 0 50%, #0022dd 0 75%, #000000 0); }
    #rays { background: repeating-conic-gradient(from 0.125turn at left 20px, #dd2200 0 45deg, #0022dd 0 90deg); }
  `);
  scene.root(() => <div id="page"><div id="stripes" /><div id="rings" /><div id="pie" /><div id="rays" /></div>);
  scene.expectPixel(3, 10).toBeColor("#dd2200");
  scene.expectPixel(8, 10).toBeColor("#0022dd");
  scene.expectPixel(75, 10).toBeColor("#dd2200");
  scene.expectPixel(42, 60).toBeColor("#dd2200");
  scene.expectPixel(47, 60).toBeColor("#0022dd");
  scene.expectPixel(52, 60).toBeColor("#dd2200");
  scene.expectPixel(50, 85).toBeColor("#dd2200");
  scene.expectPixel(50, 115).toBeColor("#00aa77");
  scene.expectPixel(30, 115).toBeColor("#0022dd");
  scene.expectPixel(30, 85).toBeColor("#000000");
  scene.expectPixel(5, 122).toBeColor("#0022dd");
  scene.expectPixel(40, 130).toBeColor("#dd2200");
  scene.expectPixel(40, 150).toBeColor("#0022dd");
});

describeScene("The boxes that content makes", scene => {
  scene.env({ platform: "macos", viewport: { width: 200, height: 160, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(`
    #page { width: 200px; height: 160px; background: #ffffff; }
    .box { position: relative; width: 80px; height: 40px; background: #eeeeee; }
    .box::before { content: ""; position: absolute; left: 10px; top: 10px; width: 20px; height: 20px; background: #dd2200; }
    .box::after { content: attr(class); display: block; margin-left: 40px; width: 20px; height: 30px; background: #0022dd; color: #0022dd; font-size: 8px; }
    .box:active::before { background: #00aa77; }
    .none::before { content: none; }
    .row { display: flex; width: 80px; height: 20px; }
    .row::before, .row::after { content: ""; flex: 1; background: #dd2200; }
    .row::after { background: #000000; }
  `);
  const pressed = signal(0);
  scene.root(() => <div id="page"><div id="box" className="box" onClick={() => { pressed.set(pressed.get() + 1); }} /><div className="box none" /><div className="row"><b id="middle" style={{ width: "20px" }}>{pressed.get()}</b></div></div>);
  scene.expectPixel(20, 20).toBeColor("#dd2200");
  scene.expectPixel(50, 28).toBeColor("#0022dd");
  scene.expectPixel(20, 60).toBeColor("#eeeeee");
  scene.expectPixel(15, 90).toBeColor("#dd2200");
  scene.expectPixel(65, 90).toBeColor("#000000");
  scene.action("a click on one", action => {
    action.expectLayoutToMatchBox("#middle", { x: 30, y: 80, width: 20, height: 20 });
    action.expectHitTestToBe({ x: 20, y: 20 }, "#box");
    action.click({ x: 20, y: 20 });
  });
  if (pressed.get() !== 1) throw new Error("a click on the box is one on its element");
});

describeScene("What clip-path leaves of a box", scene => {
  scene.env({ platform: "macos", viewport: { width: 200, height: 160, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(`
    #page { width: 200px; height: 160px; background: #ffffff; }
    .box { width: 96px; height: 64px; background: #0022dd; }
    #circle { clip-path: circle(24px at 30px 60%); }
    #inset { clip-path: inset(10px 0 round 100px); }
  `);
  scene.root(() => <div id="page"><div id="circle" className="box" /><div id="inset" className="box" /></div>);
  scene.expectPixel(30, 38).toBeColor("#0022dd");
  scene.expectPixel(5, 5).toBeColor("#ffffff");
  scene.expectPixel(60, 38).toBeColor("#ffffff");
  scene.expectPixel(48, 78).toBeColor("#0022dd");
  scene.expectPixel(48, 70).toBeColor("#ffffff");
  scene.expectPixel(2, 76).toBeColor("#ffffff");
  scene.action("a touch", action => {
    action.expectHitTestToBe({ x: 30, y: 38 }, "#circle");
    action.expectHitTestToBe({ x: 80, y: 38 }, "#page");
  });
});

console.log("TS_NATIVE_UI_SCENE_CSS_PAINT_DONE");
