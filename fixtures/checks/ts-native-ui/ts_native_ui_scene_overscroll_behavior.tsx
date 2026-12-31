import { console } from "native:console";
import type { UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

// No fim de uma caixa com `overscroll-behavior: contain` a rolagem não passa para a de fora; sem ela, passa.
function App(): UINode {
  return (
    <div id="outer">
      <div id="kept" className="inner"><div className="tall" /></div>
      <div id="hidden" className="inner"><div className="tall" /></div>
      <div id="open" className="inner"><div className="tall" /></div>
      <div id="after" />
    </div>
  );
}

describeScene("OverscrollBehavior", scene => {
  scene.env({ platform: "android", viewport: { width: 300, height: 400, density: 1 }, backend: "software-reference", inset: 0, tolerance: 0 });
  scene.root(() => <App />);
  scene.css(`
    #outer { height: 400px; overflow-y: auto; }
    .inner { height: 100px; overflow-y: auto; }
    #kept { overscroll-behavior: contain; }
    #hidden { overflow-y: hidden; overscroll-behavior-y: none; }
    .tall { height: 150px; }
    #after { height: 600px; }
  `);
  scene.action("o fim da caixa que segura não move a de fora", action => {
    action.scroll("#kept", { deltaY: 200 });
    action.scroll("#kept", { deltaY: 200 });
    action.expectLayout("#after").toMatchBox({ x: 0, y: 300, width: 300, height: 600 });
    action.scroll("#hidden", { deltaY: 200 });
    action.expectLayout("#after").toMatchBox({ x: 0, y: 300, width: 300, height: 600 });
  });
  scene.action("a caixa sem a propriedade passa a rolagem", action => {
    action.scroll("#open", { deltaY: 200 });
    action.scroll("#open", { deltaY: 200 });
    action.expectLayout("#after").toMatchBox({ x: 0, y: 100, width: 300, height: 600 });
  });
});

console.log("TS_NATIVE_UI_SCENE_OVERSCROLL_BEHAVIOR_DONE");
