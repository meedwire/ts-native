import { console } from "native:console";
import type { UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

function App(): UINode {
  return (
    <div id="scroller">
      <div id="snapone">A</div>
      <div id="snaptwo">B</div>
    </div>
  );
}

describeScene("ScrollSnapScrollbarContract", scene => {
  scene.env({ platform: "android", viewport: { width: 240, height: 160, density: 1 }, backend: "software-reference", inset: 0, tolerance: 0 });
  scene.root(() => <App />);
  scene.css(`
    #scroller { width: 120px; height: 60px; overflow: auto; scroll-snap-type: y mandatory; scrollbar-width: auto; background-color: #111111; font-size: 10px; line-height: 12px; }
    #snapone { width: 120px; height: 60px; scroll-snap-align: start; color: #ffffff; background-color: #222222; }
    #snaptwo { width: 120px; height: 60px; scroll-snap-align: start; color: #ffffff; background-color: #333333; }
  `);

  scene.expectLayout("#scroller").toMatchBox({ x: 0, y: 0, width: 120, height: 60 });
  scene.expectLayout("#snapone").toMatchBox({ x: 0, y: 0, width: 120, height: 60 });
  scene.expectLayout("#snaptwo").toMatchBox({ x: 0, y: 60, width: 120, height: 60 });
  scene.expectPaint().toContainCommands([
    { op: "drawRect", selector: "#scroller", color: "#111111" },
    { op: "drawRect", selector: "#snapone", color: "#222222" },
    { op: "clipPushRect", selector: "#scroller" },
    { op: "clipPop" },
  ]);
  // Parada, a caixa nao mostra barra.
  scene.expectPaint().notToContainCommands([{ op: "drawRoundedRect", color: "#808080a0" }]);
  scene.action("snap-scroll", action => {
    action.scroll("#scroller", { deltaY: 46 });
    action.expectDispatch().toMatch({ handled: true, target: "#snapone", currentTarget: "#scroller", handler: "", scrollKey: "#scroller", scrollTop: 60 });
    action.expectPaint().toContainCommands([
      { op: "clipPushRect", selector: "#scroller" },
      { op: "drawRect", color: "#333333" },
      { op: "drawRoundedRect", color: "#808080a0" },
      { op: "clipPop" },
    ]);
  });
});

console.log("TS_NATIVE_UI_WEB_SCROLL_SNAP_SCROLLBAR_CONTRACT_DONE");
