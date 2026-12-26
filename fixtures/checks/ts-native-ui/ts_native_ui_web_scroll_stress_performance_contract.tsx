import { console } from "native:console";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

const selectedState = signal<string>("idle");

function activateRow(): void {
  selectedState.set("selected");
}

function StatefulRows(): UINode {
  return (
    <div id="state-viewport">
      <div id="state-row-0" className="state-row" onClick={activateRow}>
        <span id="state-row-0-title" className="state-title">state row 000</span>
        <span id="state-row-0-value" className="state-value" value={selectedState} />
      </div>
      <div id="state-row-1" className="state-row" onClick={activateRow}>
        <span id="state-row-1-title" className="state-title">state row 001</span>
        <span id="state-row-1-value" className="state-value" value={selectedState} />
      </div>
      <div id="state-row-2" className="state-row" onClick={activateRow}>
        <span id="state-row-2-title" className="state-title">state row 002</span>
        <span id="state-row-2-value" className="state-value" value={selectedState} />
      </div>
      <div id="state-row-3" className="state-row" onClick={activateRow}>
        <span id="state-row-3-title" className="state-title">state row 003</span>
        <span id="state-row-3-value" className="state-value" value={selectedState} />
      </div>
      <div id="state-row-4" className="state-row" onClick={activateRow}>
        <span id="state-row-4-title" className="state-title">state row 004</span>
        <span id="state-row-4-value" className="state-value" value={selectedState} />
      </div>
      <div id="state-row-5" className="state-row" onClick={activateRow}>
        <span id="state-row-5-title" className="state-title">state row 005</span>
        <span id="state-row-5-value" className="state-value" value={selectedState} />
      </div>
    </div>
  );
}

const canonicalRuntimeClickState = signal<string>("idle");

function markCanonicalRuntimeClick(): void {
  canonicalRuntimeClickState.set("clicked");
}

function CanonicalRuntimeRows(): UINode {
  return (
    <div id="canonical-runtime-viewport">
      <div id="canonical-runtime-list">
        <div id="canonical-runtime-row-000" className="canonical-runtime-row" onClick={markCanonicalRuntimeClick}>canonical row 000</div>
        <div id="canonical-runtime-row-001" className="canonical-runtime-row" onClick={markCanonicalRuntimeClick}>canonical row 001</div>
        <div id="canonical-runtime-row-002" className="canonical-runtime-row" onClick={markCanonicalRuntimeClick}>canonical row 002</div>
        <div id="canonical-runtime-row-003" className="canonical-runtime-row" onClick={markCanonicalRuntimeClick}>canonical row 003</div>
        <div id="canonical-runtime-row-004" className="canonical-runtime-row" onClick={markCanonicalRuntimeClick}>canonical row 004</div>
        <div id="canonical-runtime-row-005" className="canonical-runtime-row" onClick={markCanonicalRuntimeClick}>canonical row 005</div>
        <div id="canonical-runtime-row-006" className="canonical-runtime-row" onClick={markCanonicalRuntimeClick}>canonical row 006</div>
        <div id="canonical-runtime-row-007" className="canonical-runtime-row" onClick={markCanonicalRuntimeClick}>canonical row 007</div>
        <div id="canonical-runtime-row-008" className="canonical-runtime-row" onClick={markCanonicalRuntimeClick}>canonical row 008</div>
        <div id="canonical-runtime-row-009" className="canonical-runtime-row" onClick={markCanonicalRuntimeClick}>canonical row 009</div>
        <div id="canonical-runtime-row-010" className="canonical-runtime-row" onClick={markCanonicalRuntimeClick}>canonical row 010</div>
        <div id="canonical-runtime-row-011" className="canonical-runtime-row" onClick={markCanonicalRuntimeClick}>canonical row 011</div>
        <div id="canonical-runtime-row-012" className="canonical-runtime-row" onClick={markCanonicalRuntimeClick}>canonical row 012</div>
        <div id="canonical-runtime-row-013" className="canonical-runtime-row" onClick={markCanonicalRuntimeClick}>canonical row 013</div>
        <div id="canonical-runtime-row-014" className="canonical-runtime-row" onClick={markCanonicalRuntimeClick}>canonical row 014</div>
        <div id="canonical-runtime-row-015" className="canonical-runtime-row" onClick={markCanonicalRuntimeClick}>canonical row 015</div>
        <div id="canonical-runtime-row-016" className="canonical-runtime-row" onClick={markCanonicalRuntimeClick}>canonical row 016</div>
        <div id="canonical-runtime-row-017" className="canonical-runtime-row" onClick={markCanonicalRuntimeClick}>canonical row 017</div>
        <div id="canonical-runtime-row-018" className="canonical-runtime-row" onClick={markCanonicalRuntimeClick}>canonical row 018</div>
        <div id="canonical-runtime-row-019" className="canonical-runtime-row" onClick={markCanonicalRuntimeClick}>canonical row 019</div>
        <div id="canonical-runtime-row-020" className="canonical-runtime-row" onClick={markCanonicalRuntimeClick}>canonical row 020</div>
        <div id="canonical-runtime-row-021" className="canonical-runtime-row" onClick={markCanonicalRuntimeClick}>canonical row 021</div>
        <div id="canonical-runtime-row-022" className="canonical-runtime-row" onClick={markCanonicalRuntimeClick}>canonical row 022</div>
        <div id="canonical-runtime-row-023" className="canonical-runtime-row" onClick={markCanonicalRuntimeClick}>canonical row 023</div>
        <div id="canonical-runtime-row-024" className="canonical-runtime-row" onClick={markCanonicalRuntimeClick}>canonical row 024</div>
        <div id="canonical-runtime-row-025" className="canonical-runtime-row" onClick={markCanonicalRuntimeClick}>canonical row 025</div>
        <div id="canonical-runtime-row-026" className="canonical-runtime-row" onClick={markCanonicalRuntimeClick}>canonical row 026</div>
        <div id="canonical-runtime-row-027" className="canonical-runtime-row" onClick={markCanonicalRuntimeClick}>canonical row 027</div>
        <div id="canonical-runtime-row-028" className="canonical-runtime-row" onClick={markCanonicalRuntimeClick}>canonical row 028</div>
        <div id="canonical-runtime-row-029" className="canonical-runtime-row" onClick={markCanonicalRuntimeClick}>canonical row 029</div>
        <div id="canonical-runtime-row-030" className="canonical-runtime-row" onClick={markCanonicalRuntimeClick}>canonical row 030</div>
        <div id="canonical-runtime-row-031" className="canonical-runtime-row" onClick={markCanonicalRuntimeClick}>canonical row 031</div>
        <div id="canonical-runtime-clipped" className="canonical-runtime-row">canonical hidden overflow clipped row</div>
      </div>
    </div>
  );
}

describeScene("ScrollStressLongListPerformanceContract", scene => {
  scene.env({ platform: "android", viewport: { width: 260, height: 220, density: 1 }, backend: "software-reference", inset: 0, tolerance: 0 });
  scene.html(`
    <div id="viewport">
      <div id="list">
        <div class="stress-row" id="row-000"><span id="row-000-title" class="row-title">stress row 000</span><span class="row-state">idle</span></div>
        <div class="stress-row" id="row-001"><span id="row-001-title" class="row-title">stress row 001</span><span class="row-state">idle</span></div>
        <div class="stress-row" id="row-002"><span id="row-002-title" class="row-title">stress row 002</span><span class="row-state">idle</span></div>
        <div class="stress-row" id="row-003"><span id="row-003-title" class="row-title">stress row 003</span><span class="row-state">idle</span></div>
        <div class="stress-row" id="row-004"><span id="row-004-title" class="row-title">stress row 004</span><span class="row-state">idle</span></div>
        <div class="stress-row" id="row-005"><span id="row-005-title" class="row-title">stress row 005</span><span class="row-state">idle</span></div>
        <div id="nested-scroll"><div id="nested-visible">nested visible</div><div id="nested-hidden">nested hidden</div></div>
        <div class="stress-row" id="row-006"><span id="row-006-title" class="row-title">stress row 006</span><span class="row-state">idle</span></div>
        <div class="stress-row" id="row-007"><span id="row-007-title" class="row-title">stress row 007</span><span class="row-state">idle</span></div>
        <div class="stress-row" id="row-008"><span id="row-008-title" class="row-title">stress row 008</span><span class="row-state">idle</span></div>
        <div class="stress-row" id="row-009"><span id="row-009-title" class="row-title">stress row 009</span><span class="row-state">idle</span></div>
        <div class="stress-row" id="row-010"><span id="row-010-title" class="row-title">stress row 010</span><span class="row-state">idle</span></div>
        <div class="stress-row" id="row-011"><span id="row-011-title" class="row-title">stress row 011</span><span class="row-state">idle</span></div>
        <div class="stress-row" id="row-012"><span id="row-012-title" class="row-title">stress row 012</span><span class="row-state">idle</span></div>
        <div class="stress-row" id="row-013"><span id="row-013-title" class="row-title">stress row 013</span><span class="row-state">selected</span></div>
        <div class="stress-row" id="row-014"><span id="row-014-title" class="row-title">stress row 014</span><span class="row-state">idle</span></div>
        <div class="stress-row" id="row-015"><span id="row-015-title" class="row-title">stress row 015</span><span class="row-state">idle</span></div>
        <div class="stress-row" id="row-016"><span id="row-016-title" class="row-title">stress row 016</span><span class="row-state">idle</span></div>
        <div class="stress-row" id="row-017"><span id="row-017-title" class="row-title">stress row 017</span><span class="row-state">idle</span></div>
        <div class="stress-row" id="row-018"><span id="row-018-title" class="row-title">stress row 018</span><span class="row-state">idle</span></div>
        <div class="stress-row" id="row-019"><span id="row-019-title" class="row-title">stress row 019</span><span class="row-state">idle</span></div>
        <div class="stress-row" id="row-020"><span id="row-020-title" class="row-title">stress row 020</span><span class="row-state">idle</span></div>
        <div class="stress-row" id="row-021"><span id="row-021-title" class="row-title">stress row 021</span><span class="row-state">idle</span></div>
        <div class="stress-row" id="row-022"><span id="row-022-title" class="row-title">stress row 022</span><span class="row-state">idle</span></div>
        <div class="stress-row" id="row-023"><span id="row-023-title" class="row-title">stress row 023</span><span class="row-state">idle</span></div>
        <div class="stress-row" id="row-024"><span id="row-024-title" class="row-title">stress row 024</span><span class="row-state">idle</span></div>
        <div class="stress-row" id="row-025"><span id="row-025-title" class="row-title">stress row 025</span><span class="row-state">idle</span></div>
        <div class="stress-row" id="row-026"><span id="row-026-title" class="row-title">stress row 026</span><span class="row-state">idle</span></div>
        <div class="stress-row" id="row-027"><span id="row-027-title" class="row-title">stress row 027</span><span class="row-state">idle</span></div>
        <div class="stress-row" id="row-028"><span id="row-028-title" class="row-title">stress row 028</span><span class="row-state">idle</span></div>
        <div class="stress-row" id="row-029"><span id="row-029-title" class="row-title">stress row 029</span><span class="row-state">idle</span></div>
        <div class="stress-row" id="row-030"><span id="row-030-title" class="row-title">stress row 030</span><span class="row-state">idle</span></div>
        <div class="stress-row" id="row-031"><span id="row-031-title" class="row-title">stress row 031</span><span class="row-state">idle</span></div>
      </div>
    </div>
  `);
  scene.css(`
    #viewport { width: 220px; height: 160px; overflow: auto; scrollbar-width: auto; background-color: #101820; color: #f8fafc; font-size: 10px; line-height: 12px; }
    #list { width: 220px; background-color: #17212b; }
    .stress-row { width: 220px; height: 32px; background-color: #203040; color: #f8fafc; }
    .row-title { display: block; width: 160px; height: 16px; color: #ffffff; font-size: 10px; line-height: 12px; }
    .row-state { display: block; width: 80px; height: 12px; color: #93c5fd; font-size: 10px; line-height: 12px; }
    #nested-scroll { width: 140px; height: 24px; overflow: auto; background-color: #304050; color: #ffffff; font-size: 10px; line-height: 12px; }
    #nested-visible, #nested-hidden { width: 140px; height: 24px; background-color: #405060; color: #ffffff; }
    #nested-hidden { background-color: #ff00ff; }
  `);

  scene.expectLayout("#viewport").toMatchBox({ x: 0, y: 0, width: 220, height: 160 });
  scene.expectLayout("#nested-scroll").toMatchBox({ x: 0, y: 192, width: 140, height: 24 });
  scene.expectLayout("#nested-hidden").toMatchBox({ x: 0, y: 216, width: 140, height: 24 });
  scene.expectLayout("#row-031").toMatchBox({ x: 0, y: 1016, width: 220, height: 32 });
  scene.expectPaint().toContainCommands([
    { op: "clipPushRect", selector: "#viewport" },
    { op: "drawText", selector: "#row-000-title", text: "stress row 000" },
    { op: "clipPop" },
  ]);
  scene.expectFailureToContain("initial-outside-viewport-paint-absent", s => {
    s.expectPaint().toContainCommands([{ op: "drawText", selector: "#row-020-title", text: "stress row 020" }]);
  }, ["paint nao contem comando esperado"]);
  scene.expectPerformance().toRespect({ drawCalls: 80, layoutElements: 1000 });
  scene.action("scroll-long-list", action => {
    action.scroll("#viewport", { deltaY: 432 });
    action.expectDispatch().toMatch({ handled: true, currentTarget: "#viewport", handler: "", scrollKey: "#viewport", scrollTop: 432 });
    action.expectTransaction().toMatch({ contentRevisionDelta: 0 });
    action.expectPaint().toContainCommands([
      { op: "clipPushRect", selector: "#viewport" },
      { op: "drawText", selector: "#row-014-title", text: "stress row 014" },
      { op: "drawText", text: "selected" },
      { op: "clipPop" },
    ]);
    action.expectPerformance().toRespect({ drawCalls: 80, layoutElements: 1000 });
  });
  scene.expectFailureToContain("scrolled-out-row-000-paint-absent", s => {
    s.action("scroll-long-list-negative", action => {
      action.scroll("#viewport", { deltaY: 432 });
      action.expectPaint().toContainCommands([{ op: "drawText", selector: "#row-000-title", text: "stress row 000" }]);
    });
  }, ["paint nao contem comando esperado"]);
});

describeScene("NestedScrollClipPerformanceContract", scene => {
  scene.env({ platform: "android", viewport: { width: 260, height: 180, density: 1 }, backend: "software-reference", inset: 0, tolerance: 0 });
  scene.html(`
    <div id="nested-parent">
      <div id="nested-before">before</div>
      <div id="nested-scroll"><div id="nested-visible">nested visible</div><div id="nested-hidden">nested hidden</div></div>
      <div id="nested-after">after outside</div>
    </div>
  `);
  scene.css(`
    #nested-parent { width: 180px; height: 48px; overflow: hidden; background-color: #111827; color: #ffffff; font-size: 10px; line-height: 12px; }
    #nested-before { width: 180px; height: 24px; background-color: #1f2937; color: #ffffff; }
    #nested-scroll { width: 140px; height: 24px; overflow: auto; background-color: #304050; color: #ffffff; }
    #nested-visible, #nested-hidden { width: 140px; height: 24px; background-color: #405060; color: #ffffff; }
    #nested-hidden { background-color: #506070; }
    #nested-after { width: 180px; height: 48px; background-color: #ff00ff; color: #ffffff; }
  `);

  scene.expectPaint().toContainCommands([
    { op: "clipPushRect", selector: "#nested-parent" },
    { op: "clipPushRect", selector: "#nested-scroll" },
    { op: "drawText", selector: "#nested-visible", text: "nested visible" },
    { op: "clipPop" },
  ]);
  scene.expectFailureToContain("nested-parent-outside-paint-absent", s => {
    s.expectPaint().toContainCommands([{ op: "drawText", selector: "#nested-after", text: "after outside" }]);
  }, ["paint nao contem comando esperado"]);
  scene.expectFailureToContain("nested-scroll-initial-hidden-paint-absent", s => {
    s.expectPaint().toContainCommands([{ op: "drawText", selector: "#nested-hidden", text: "nested hidden" }]);
  }, ["paint nao contem comando esperado"]);
  scene.action("nested-scroll-keeps-parent-clip", action => {
    action.scroll("#nested-scroll", { deltaY: 24 });
    action.expectDispatch().toMatch({ handled: true, currentTarget: "#nested-scroll", handler: "", scrollKey: "#nested-scroll", scrollTop: 24 });
    action.expectPaint().toContainCommands([
      { op: "clipPushRect", selector: "#nested-parent" },
      { op: "clipPushRect", selector: "#nested-scroll" },
      { op: "drawText", selector: "#nested-hidden", text: "nested hidden" },
      { op: "clipPop" },
    ]);
  });
  scene.expectFailureToContain("nested-visible-scrolled-out-paint-absent", s => {
    s.action("nested-scroll-negative", action => {
      action.scroll("#nested-scroll", { deltaY: 24 });
      action.expectPaint().toContainCommands([{ op: "drawText", selector: "#nested-visible", text: "nested visible" }]);
    });
  }, ["paint nao contem comando esperado"]);
});

describeScene("ScrollStressReactiveStateContract", scene => {
  scene.env({ platform: "android", viewport: { width: 260, height: 220, density: 1 }, backend: "software-reference", inset: 0, tolerance: 0 });
  scene.root(() => <StatefulRows />);
  scene.css(`
    #state-viewport { width: 220px; height: 96px; overflow: auto; background-color: #101820; color: #f8fafc; font-size: 10px; line-height: 12px; }
    .state-row { width: 220px; height: 32px; background-color: #203040; color: #f8fafc; }
    .state-title { display: block; width: 160px; height: 16px; color: #ffffff; font-size: 10px; line-height: 12px; }
    .state-value { display: block; width: 80px; height: 12px; color: #93c5fd; font-size: 10px; line-height: 12px; }
  `);

  scene.expectText("#state-row-0-value").toHaveLines([{ text: "idle" }]);
  scene.action("state-change-after-scroll", action => {
    action.scroll("#state-viewport", { deltaY: 32 });
    action.expectDispatch().toMatch({ handled: true, currentTarget: "#state-viewport", handler: "", scrollKey: "#state-viewport", scrollTop: 32 });
    action.click("#state-row-2");
    action.expectDispatch().toMatch({ handled: true, handler: "onClick", currentTarget: "#state-row-2" });
    action.expectTransaction().toMatch({ contentRevisionDelta: 1 });
    action.expectText("#state-row-2-value").toHaveLines([{ text: "selected" }]);
  });
});

console.log("TS_NATIVE_UI_WEB_SCROLL_STRESS_PERFORMANCE_CONTRACT_DONE");
