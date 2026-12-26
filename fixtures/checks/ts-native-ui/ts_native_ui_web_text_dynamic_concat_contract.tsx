import { console } from "native:console";
import type { UINode } from "@meedwire/ts-native-ui";
import { signal } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

const remainingSeconds = signal<number>(15);

function App(): UINode {
  const snapshot = { remainingSeconds: remainingSeconds.get() };
  return (
    <div id="root">
      <span id="child-text" className="timer">{snapshot.remainingSeconds + "s"}</span>
      <span id="value-text" className="timer" value={"" + snapshot.remainingSeconds + "s"} />
    </div>
  );
}

describeScene("TextDynamicConcatContract", scene => {
  remainingSeconds.set(15);
  scene.env({
    platform: "android",
    viewport: { width: 160, height: 72, density: 1 },
    backend: "software-reference",
    inset: 0,
    tolerance: 0,
  });
  scene.root(() => <App />);
  scene.css(`
    #root {
      width: 160px;
      height: 72px;
      background-color: #101317;
    }

    .timer {
      display: block;
      width: 80px;
      height: 24px;
      color: #ffffff;
      font-size: 14px;
      line-height: 24px;
      white-space: nowrap;
    }
  `);
  scene.expectText("#child-text").toHaveLines([{ text: "15s", height: 24 }]);
  scene.expectText("#value-text").toHaveLines([{ text: "15s", height: 24 }]);
  scene.expectPaint().toContainCommands([
    { op: "drawText", selector: "#child-text", text: "15s" },
    { op: "drawText", selector: "#value-text", text: "15s" },
  ]);
});

console.log("TS_NATIVE_UI_WEB_TEXT_DYNAMIC_CONCAT_CONTRACT_DONE");
