import { console } from "native:console";
import { signal } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

const count = signal<number>(0);
const label = signal<string>("Txn 0");
let intermediateNotifications = 0;

count.subscribe((_value) => {
  if (label.get() !== "Txn 1") intermediateNotifications += 1;
});

function handleButtonAction(): void {
  count.set(1);
  label.set("Txn 1");
}

describeScene("SceneActionTransactionState", scene => {
  scene.env({
    platform: "android",
    viewport: { width: 180, height: 80, density: 1 },
    backend: "software-reference",
    inset: 0,
  });

  scene.css(`
    #root {
      width: 180px;
      height: 80px;
      background-color: #101317;
    }
    #button {
      width: 120px;
      height: 44px;
      padding: 0;
      border: 0;
      color: #ffffff;
      background-color: #1d4ed8;
      border-radius: 6px;
      font-size: 16px;
      line-height: 20px;
    }
  `);

  scene.root(() => (
    <div id="root">
      <button id="button" value={label} onClick={handleButtonAction} />
    </div>
  ));

  scene.expectLayout("#button").toMatchBox({ x: 0, y: 0, width: 120, height: 44 });
  scene.expectComputedStyle("#button").toMatch({
    width: 120,
    height: 44,
    backgroundColor: "#1d4ed8",
    color: "#ffffff",
  });
  scene.expectText("#button").toHaveLines([{ text: "Txn 0", x: 40.547, y: 12, height: 20 }]);
  scene.expectHitTest({ x: 20, y: 20 }).toBe("#button");
  scene.expectHitTest({ x: 150, y: 20 }).toBe("#root");

  scene.action("click button", action => {
    action.click("#button");
    action.expectDispatch().toMatch({
      handled: true,
      handler: "onClick",
      target: "#button",
      currentTarget: "#button",
    });
    action.expectTransaction().toMatch({
      contentRevisionDelta: 1,
    });
    if (intermediateNotifications !== 0) throw new Error("transaction published intermediate state");
    action.expectComputedStyle("#button").toMatch({ backgroundColor: "#1d4ed8", color: "#ffffff" });
    action.expectText("#button").toHaveLines([{ text: "Txn 1", x: 40.547, y: 12, height: 20 }]);
    action.expectPaint().toContainCommands([
      { op: "drawText", selector: "#button", text: "Txn 1" },
    ]);
  });
});

console.log("TS_NATIVE_UI_SCENE_ACTION_TRANSACTION_STATE_DONE");
