import { console } from "native:console";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

const label = signal<string>("0");

function increment(): void {
  label.set("1");
}

function App(): UINode {
  return (
    <div id="viewport">
      <button id="button" value={label} onClick={increment} />
      <div id="content">Scrollable content</div>
    </div>
  );
}

describeScene("ScrollReactivePerformanceContract", scene => {
  scene.env({ platform: "android", viewport: { width: 200, height: 140, density: 1 }, backend: "software-reference", inset: 0, tolerance: 0 });
  scene.root(() => <App />);
  scene.css(`
    #viewport { width: 120px; height: 60px; overflow: auto; background-color: #121212; font-size: 10px; line-height: 12px; }
    #button { display: block; width: 80px; height: 24px; background-color: #242424; color: #ffffff; font-size: 10px; line-height: 12px; }
    #content { width: 120px; height: 120px; background-color: #363636; color: #ffffff; }
  `);

  scene.expectLayout("#viewport").toMatchBox({ x: 0, y: 0, width: 120, height: 60 });
  scene.expectLayout("#button").toMatchBox({ x: 0, y: 0, width: 80, height: 24 });
  scene.expectText("#button").toHaveLines([{ text: "0" }]);
  scene.expectPaint().toContainCommands([{ op: "clipPushRect", selector: "#viewport" }, { op: "clipPop" }]);
  scene.expectPerformance().toRespect({ drawCalls: 12, layoutElements: 1000 });
  scene.action("scroll-down", action => {
    action.scroll("#viewport", { deltaY: 32 });
    action.expectDispatch().toMatch({ handled: true, target: "#content", currentTarget: "#viewport", handler: "", scrollKey: "#viewport", scrollTop: 32 });
    action.expectTransaction().toMatch({ contentRevisionDelta: 0 });
    action.expectPaint().toContainCommands([{ op: "clipPushRect", selector: "#viewport" }, { op: "clipPop" }]);
  });
  scene.action("scroll-up", action => {
    action.scroll("#viewport", { deltaY: -32 });
    action.expectDispatch().toMatch({ handled: true, target: "#content", currentTarget: "#viewport", handler: "", scrollKey: "#viewport", scrollTop: 0 });
    action.expectTransaction().toMatch({ contentRevisionDelta: 0 });
  });
  scene.action("click-after-scroll-reset", action => {
    action.click("#button");
    action.expectDispatch().toMatch({ handled: true, handler: "onClick", target: "#button", currentTarget: "#button" });
    action.expectTransaction().toMatch({ contentRevisionDelta: 1 });
    action.expectText("#button").toHaveLines([{ text: "1" }]);
  });
});

console.log("TS_NATIVE_UI_WEB_SCROLL_REACTIVE_PERFORMANCE_CONTRACT_DONE");
