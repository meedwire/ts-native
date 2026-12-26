import { console } from "native:console";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { signal, usePathname, type UIToggleEvent } from "@meedwire/ts-native-ui";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// What elements of HTML do by themselves, compiled. The numbers are of Chrome; `fixtures/screens/css-paint` compares the whole page.
describeScene("A dialog and what is hidden", scene => {
  scene.env({ platform: "macos", viewport: { width: 200, height: 160, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(`
    #page { width: 200px; height: 160px; background: #ddeeff; }
    #words, #last { width: 50px; height: 20px; margin: 0; background: #ffcc88; }
    .in { width: 40px; height: 20px; }
  `);
  const on = signal(false);
  scene.root(() => (
    <div id="page">
      <dialog id="dialog" open={on.get()}><div className="in" /></dialog>
      <p id="words" hidden={on.get()} />
      <div id="last" onClick={() => { on.set(!on.get()); }} />
    </div>
  ));
  scene.expectLayout("#last").toMatchBox({ x: 0, y: 20, width: 50, height: 20 });
  scene.expectPixel(62, 1).toBeColor("#ddeeff");
  scene.action("both change with the app", action => {
    action.click({ x: 10, y: 30 });
    action.expectLayoutToMatchBox("#last", { x: 0, y: 0, width: 50, height: 20 });
    action.expectLayoutToMatchBox("#dialog", { x: 61, y: 0, width: 78, height: 58 });
  });
  scene.expectPixel(62, 1).toBeColor("#000000");
  scene.expectPixel(70, 10).toBeColor("#ffffff");
});

describeScene("Links", scene => {
  scene.env({ platform: "macos", viewport: { width: 200, height: 160, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(`
    #page { width: 200px; height: 160px; background: #ffffff; }
    a { display: block; width: 100px; height: 20px; margin-bottom: 10px; }
    a:link { background: currentColor; }
    a:focus-visible { width: 120px; }
  `);
  const Where = () => <p id={usePathname() === "/orders/7" ? "there" : "here"} />;
  scene.root(() => <div id="page"><a id="inside" href="/orders/7" /><a id="outside" href="https://example.com/" /><a id="none" /><Where /></div>);
  scene.expectPixel(10, 10).toBeColor("#0000ee");
  scene.expectPixel(10, 70).toBeColor("#ffffff");
  scene.action("one of the app", action => { action.click("#inside"); });
  scene.expectLayout("#there").toMatchBox({ x: 0, y: 96, width: 200, height: 0 });
  scene.expectOpenedLink("");
  scene.action("one of the web", action => { action.click("#outside"); });
  scene.expectOpenedLink("https://example.com/");
});

describeScene("Bars", scene => {
  scene.env({ platform: "macos", viewport: { width: 200, height: 160, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(`
    #page { width: 200px; height: 160px; background: #ffffff; }
    progress, meter { display: block; }
    .plain { height: 20px; background: #dddddd; }
  `);
  const value = signal(0.25);
  scene.root(() => <div id="page"><progress id="more" value={value} onClick={() => value.set(0.75)} /><meter value={2} max={10} low={3} high={8} optimum={9} /><progress className="plain" value={1} max={2} /></div>);
  scene.expectLayout("#more").toMatchBox({ x: 0, y: 0, width: 160, height: 16 });
  scene.expectPixel(20, 8).toBeColor("#0075ff");
  scene.expectPixel(80, 8).toBeColor("#efefef");
  scene.expectPixel(8, 24).toBeColor("#d83b01");
  scene.expectPixel(79, 34).toBeColor("#008000");
  scene.expectPixel(81, 50).toBeColor("#808080");
  scene.action("more of it", action => { action.click("#more"); });
  scene.expectPixel(80, 8).toBeColor("#0075ff");
  scene.expectPixel(130, 8).toBeColor("#efefef");
});

describeScene("Folds", scene => {
  scene.env({ platform: "macos", viewport: { width: 200, height: 160, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(`
    #page { width: 200px; height: 160px; background: #ffffff; }
    summary { height: 40px; font-size: 40px; line-height: 40px; }
    details[open] > summary { background: #dddddd; }
    #in { height: 30px; background: #00aa77; }
    .plain { list-style: none; }
    #said { height: 10px; } .open { width: 50px; } .closed { width: 90px; }
  `);
  const told = signal("nothing");
  scene.root(() => (
    <div id="page">
      <details onToggle={(event: UIToggleEvent) => { told.set(event.open ? "open" : "closed"); }}><summary id="head" />loose words<div id="in" /></details>
      <details><summary className="plain" /></details>
      <div id="said" className={told.get()} />
    </div>
  ));
  scene.expectLayout("#in").toMatchBox({ x: 0, y: 0, width: 0, height: 0 });
  scene.expectPixel(3, 20).toBeColor("#000000");
  scene.expectPixel(3, 60).toBeColor("#ffffff");
  scene.expectPixel(100, 10).toBeColor("#ffffff");
  scene.action("open it", action => { action.click("#head"); });
  scene.expectPixel(13, 25).toBeColor("#000000");
  scene.expectPixel(3, 30).toBeColor("#dddddd");
  scene.expectPixel(100, 80).toBeColor("#00aa77");
  scene.expectLayout("#said").toMatchBox({ x: 0, y: 131, width: 50, height: 10 });
  scene.action("close it", action => { action.click("#head"); });
  scene.expectPixel(3, 20).toBeColor("#000000");
  scene.expectPixel(100, 80).toBeColor("#ffffff");
  scene.expectLayout("#said").toMatchBox({ x: 0, y: 80, width: 90, height: 10 });
});

describeScene("A set that is off", scene => {
  scene.env({ platform: "macos", viewport: { width: 200, height: 160, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(`
    fieldset { margin: 0; padding: 0; border: 0; }
    button { display: block; width: 80px; height: 20px; padding: 0; border: 0; background: #0022dd; }
    button:disabled { background: #aaaaaa; }
  `);
  const off = signal(true), count = signal(1);
  scene.root(() => <div><fieldset disabled={off.get()}><button id="more" style={{ width: count.get() * 20 + "px" }} onClick={() => count.set(count.get() + 1)} /></fieldset><button id="on" onClick={() => off.set(false)} /></div>);
  scene.expectPixel(10, 10).toBeColor("#aaaaaa");
  scene.action("nothing happens", action => { action.click("#more"); });
  scene.expectLayout("#more").toMatchBox({ x: 0, y: 0, width: 20, height: 20 });
  scene.action("on again", action => { action.click("#on"); });
  scene.expectPixel(10, 10).toBeColor("#0022dd");
  scene.action("one more", action => { action.click("#more"); });
  scene.expectLayout("#more").toMatchBox({ x: 0, y: 0, width: 40, height: 20 });
});

describeScene("Anything takes the focus", scene => {
  scene.env({ platform: "macos", viewport: { width: 200, height: 160, density: 1 }, backend: "software-reference", inset: 0 });
  scene.css(`div div { height: 20px; background: #aaaaaa; outline: none; } div div:focus { background: #0022dd; }`);
  const has = signal(10);
  scene.root(() => <div><div tabIndex={0} onFocus={() => has.set(50)} onBlur={() => has.set(30)} /><div id="other" tabIndex={-1} /><div id="says" style={{ width: has.get() + "px" }} /></div>);
  scene.expectPixel(10, 10).toBeColor("#aaaaaa");
  scene.action("the first", action => { action.click({ x: 10, y: 10 }); });
  scene.expectPixel(10, 10).toBeColor("#0022dd");
  scene.expectLayout("#says").toMatchBox({ x: 0, y: 40, width: 50, height: 20 });
  scene.action("the other", action => { action.click("#other"); });
  scene.expectPixel(10, 30).toBeColor("#0022dd");
  scene.expectLayout("#says").toMatchBox({ x: 0, y: 40, width: 30, height: 20 });
});

console.log("TS_NATIVE_UI_SCENE_HTML_ELEMENTS_DONE");
