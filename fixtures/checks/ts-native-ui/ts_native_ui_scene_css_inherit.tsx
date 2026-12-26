import { console } from "native:console";
import { signal } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// `inherit` of what is not inherited follows the parent when it changes, down to a grandchild that takes it too, and only what takes it.
const wide = signal(false);

describeScene("InheritScene", scene => {
  scene.env({ platform: "macos", viewport: { width: 300, height: 200, density: 1 }, backend: "software-reference", inset: 0, renderMode: "incremental" });
  scene.css(`
    #page { width: 300px; height: 200px; }
    #p { width: 200px; background: #ffffff; padding: 1em; font-size: 10px; }
    #p.wide { padding: 2em; }
    #p:hover { background: #00aa77; }
    #a { width: 100px; padding: inherit; background: inherit; font-size: 30px; }
    #b { width: 40px; height: 10px; padding: inherit; background: inherit; }
    #c { width: 20px; height: 10px; background: #dd2200; }
    #next { width: 20px; height: 20px; }
  `);
  scene.root(() => (
    <div id="page">
      <div id="p" className={wide.get() ? "wide" : ""}><div id="a"><div id="b" /></div><div id="c" /></div>
      <div id="next" onClick={() => wide.set(!wide.get())} />
    </div>
  ));
  scene.expectLayout("#a").toMatchBox({ x: 10, y: 10, width: 120, height: 50 });
  scene.expectLayout("#b").toMatchBox({ x: 20, y: 20, width: 60, height: 30 });
  scene.action("the parent under the pointer", action => {
    action.hover("#c");
    action.expectPaintToContainCommands([{ op: "drawRect", selector: "#a", color: "#00aa77" }, { op: "drawRect", selector: "#b", color: "#00aa77" }]);
    action.expectWorkToRespect({ written: 4, arranged: 0 });
  });
  scene.action("the pointer goes away", action => {
    action.pointerLeave();
    action.expectPaintToContainCommands([{ op: "drawRect", selector: "#a", color: "#ffffff" }, { op: "drawRect", selector: "#b", color: "#ffffff" }]);
  });
  scene.action("the parent with another class", action => {
    action.click("#next");
    action.expectLayout("#a").toMatchBox({ x: 20, y: 20, width: 140, height: 90 });
    action.expectLayout("#b").toMatchBox({ x: 40, y: 40, width: 80, height: 50 });
  });
});

console.log("TS_NATIVE_UI_SCENE_CSS_INHERIT_DONE");
