import { console } from "native:console";
import { signal, type UILayoutEvent, type UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// `onLayout`: uma barra por cima da lista diz a sua altura, e o fim da lista sobe o mesmo tanto, no mesmo quadro.
const tall = signal(30), dock = signal(0), said = signal(0);
function hear(event: UILayoutEvent): void {
  console.log(event.type, event.currentTarget.id, event.x, event.y, event.width, event.height);
  dock.set(event.height);
  said.update((times) => times + 1);
}
function Space(): UINode { return <div id="space" style={{ height: dock.get() }} />; }
function Bar(): UINode { return <div id="bar" style={{ height: tall.get() }} onLayout={hear}><span id="times">{said.get()}</span></div>; }

describeScene("OnLayout", scene => {
  scene.env({ platform: "android", viewport: { width: 300, height: 200, density: 1 }, backend: "software-reference", inset: 0, tolerance: 0 });
  scene.root(() => (
    <div id="page">
      <div id="list"><div id="row" onClick={() => tall.set(50)} /><Space /><div id="end" /></div>
      <Bar />
    </div>
  ));
  scene.css(`
    #page { position: relative; height: 200px; }
    #row, #end { height: 40px; background-color: #333333; }
    #bar { position: absolute; left: 10px; right: 20px; bottom: 0; }
  `);
  scene.action("ao aparecer", action => {
    action.expectLayout("#end").toMatchBox({ x: 0, y: 70, width: 300, height: 40 });
    action.expectText("#times").toHaveLines([{ text: "1" }]);
  });
  scene.action("ao crescer", action => {
    action.click("#row");
    action.expectLayout("#bar").toMatchBox({ x: 10, y: 150, width: 270, height: 50 });
    action.expectLayout("#end").toMatchBox({ x: 0, y: 90, width: 300, height: 40 });
    action.expectText("#times").toHaveLines([{ text: "2" }]);
  });
});

console.log("TS_NATIVE_UI_ON_LAYOUT_DONE");
