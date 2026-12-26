import { console } from "native:console";
import { signal } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

const expanded = signal<boolean>(false);
const toneClass = signal<string>("compact");
const label = signal<string>("Cold");

function handleRefreshClick(): void {
  expanded.set(true);
  toneClass.set("expanded");
  label.set("Warm");
}

describeScene("SceneActionCacheInvalidation", scene => {
  scene.env({
    platform: "android",
    viewport: { width: 300, height: 180, density: 1 },
    backend: "software-reference",
    inset: 0,
  });

  scene.css(`
    #card {
      width: 300px;
      height: auto;
      display: flex;
      flex-direction: column;
      padding: 12px;
      box-sizing: border-box;
      background-color: #ffffff;
      border-radius: 8px;
      color: #0f172a;
    }
    #title {
      width: 276px;
      height: 24px;
      margin-bottom: 8px;
      font-size: 16px;
      line-height: 24px;
      color: #0f172a;
    }
    #body {
      width: 276px;
      height: 24px;
      margin-bottom: 12px;
      background-color: #e2e8f0;
      color: #334155;
      font-size: 14px;
      line-height: 24px;
    }
    #body.expanded {
      height: 56px;
      background-color: #dcfce7;
      color: #14532d;
    }
    #refresh {
      width: 132px;
      height: 36px;
      background-color: #7c2d12;
      color: #ffffff;
      border-radius: 6px;
      font-size: 14px;
      line-height: 20px;
    }
  `);

  scene.root(() => (
    <div id="card">
      <span id="title">Cache probe</span>
      <div id="body" className={toneClass} value={label} />
      <button id="refresh" value="Refresh" onClick={handleRefreshClick} />
    </div>
  ));

  scene.expectPerformance().toRespect({ drawCalls: 8 });
  scene.expectComputedStyle("#body").toMatch({
    height: 24,
    backgroundColor: "#e2e8f0",
    color: "#334155",
  });
  scene.expectText("#body").toHaveLines([{ text: "Cold", height: 24 }]);
  scene.expectHitTest({ x: 20, y: 92 }).toBe("#refresh");

  scene.action("refresh invalidates layout and paint", action => {
    action.click("#refresh");
    action.expectDispatch().toMatch({ handled: true, handler: "onClick", target: "#refresh", currentTarget: "#refresh" });
    action.expectTransaction().toMatch({ contentRevisionDelta: 1 });
    if (!expanded.get()) throw new Error("refresh action did not update expanded state");
    action.expectComputedStyle("#body").toMatch({
      height: 56,
      backgroundColor: "#dcfce7",
      color: "#14532d",
    });
    action.expectLayout("#body").toMatchBox({ x: 12, y: 44, width: 276, height: 56 });
    action.expectText("#body").toHaveLines([{ text: "Warm", height: 24 }]);
    action.expectPaint().toContainCommands([
      { op: "drawRect", selector: "#body", color: "#dcfce7" },
      { op: "drawText", selector: "#body", text: "Warm" },
    ]);
    action.expectHitTest({ x: 20, y: 92 }).toBe("#body");
    action.expectPerformance().toRespect({ drawCalls: 8 });
  });
});

console.log("TS_NATIVE_UI_SCENE_ACTION_CACHE_INVALIDATION_DONE");
