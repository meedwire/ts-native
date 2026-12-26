import { push, signal, type UINode } from "@meedwire/ts-native-ui";

function goBackFromOverflowScroll(): void { push("/"); }

const selectedOverflowRow = signal<string>("idle");

function selectOverflowRowHot(): void { selectedOverflowRow.set("state row hot selected"); }
function selectOverflowRowDeep(): void { selectedOverflowRow.set("stress row 012 selected"); }

export default function OverflowScrollPage(): UINode {
  return (
    <section id="scene-overflow" className="scene-panel">
      <div className="back-button" onClick={goBackFromOverflowScroll}>Back</div>
      <h2 className="scene-title">Overflow Scroll Smoke</h2>
    <>
      <div id="overflow-scroll-smoke-root" className="overflow-smoke-stack">
        <div id="overflow-scroll-state" className="overflow-state-strip">
          <span className="overflow-state-label">scroll-state</span>
          <span id="overflow-selected-row" className="overflow-state-value" value={selectedOverflowRow} />
        </div>
        <div className="overflow-workbench">
          <div className="overflow-primary-column">
            <div id="overflow-scroll-auto" className="overflow-auto overflow-stress-list">
              <div className="overflow-window-content overflow-stress-content">
                <div id="overflow-scroll-marker-top" className="overflow-marker overflow-marker-start">scroll-window-top</div>
                <div className="overflow-copy overflow-row overflow-row-alpha">content row alpha</div>
                <div className="overflow-copy overflow-row overflow-row-beta">content row beta</div>
                <div id="overflow-row-hot" className="overflow-copy overflow-row overflow-row-hot" onClick={selectOverflowRowHot}>state row hot</div>
                <div id="overflow-row-003" className="overflow-copy overflow-row overflow-row-cold">stress row 003 ready</div>
                <div id="overflow-row-004" className="overflow-copy overflow-row overflow-row-warm">stress row 004 stable</div>
                <div id="overflow-scroll-marker-snap-a" className="overflow-marker overflow-marker-snap">snap point A</div>
                <div id="overflow-row-006" className="overflow-copy overflow-row overflow-row-cold">stress row 006 recycled</div>
                <div id="overflow-row-007" className="overflow-copy overflow-row overflow-row-warm">stress row 007 measured</div>
                <div id="overflow-row-008" className="overflow-copy overflow-row overflow-row-cold">stress row 008 retained</div>
                <div id="overflow-scroll-marker-mid" className="overflow-marker overflow-marker-mid">scroll-window-mid</div>
                <div id="overflow-row-010" className="overflow-copy overflow-row overflow-row-warm">stress row 010 cache-hit</div>
                <div id="overflow-row-011" className="overflow-copy overflow-row overflow-row-cold">stress row 011 cached</div>
                <div id="overflow-row-deep" className="overflow-copy overflow-row overflow-row-hot" onClick={selectOverflowRowDeep}>stress row 012 tap-target</div>
                <div id="overflow-row-013" className="overflow-copy overflow-row overflow-row-cold">stress row 013 stable</div>
                <div id="overflow-row-014" className="overflow-copy overflow-row overflow-row-warm">stress row 014 visible-after-scroll</div>
                <div id="overflow-scroll-marker-snap-b" className="overflow-marker overflow-marker-snap">snap point B</div>
                <div id="overflow-row-016" className="overflow-copy overflow-row overflow-row-cold">stress row 016 retained</div>
                <div id="overflow-row-017" className="overflow-copy overflow-row overflow-row-warm">stress row 017 reused</div>
                <div id="overflow-row-018" className="overflow-copy overflow-row overflow-row-cold">stress row 018 precise</div>
                <div id="overflow-row-019" className="overflow-copy overflow-row overflow-row-warm">stress row 019 smooth</div>
                <div id="overflow-row-020" className="overflow-copy overflow-row overflow-row-cold">stress row 020 retained</div>
                <div id="overflow-row-021" className="overflow-copy overflow-row overflow-row-warm">stress row 021 stable</div>
                <div id="overflow-row-022" className="overflow-copy overflow-row overflow-row-cold">stress row 022 cached</div>
                <div id="overflow-row-023" className="overflow-copy overflow-row overflow-row-warm">stress row 023 measured</div>
                <div id="overflow-scroll-marker-snap-c" className="overflow-marker overflow-marker-snap">snap point C</div>
                <div id="overflow-row-025" className="overflow-copy overflow-row overflow-row-cold">stress row 025 smooth</div>
                <div id="overflow-row-026" className="overflow-copy overflow-row overflow-row-warm">stress row 026 retained</div>
                <div id="overflow-row-027" className="overflow-copy overflow-row overflow-row-cold">stress row 027 stable</div>
                <div id="overflow-row-028" className="overflow-copy overflow-row overflow-row-hot" onClick={selectOverflowRowDeep}>stress row 028 deep-state</div>
                <div id="overflow-row-029" className="overflow-copy overflow-row overflow-row-cold">stress row 029 cached</div>
                <div id="overflow-row-030" className="overflow-copy overflow-row overflow-row-warm">stress row 030 measured</div>
                <div id="overflow-row-031" className="overflow-copy overflow-row overflow-row-cold">stress row 031 smooth</div>
                <div id="overflow-row-032" className="overflow-copy overflow-row overflow-row-warm">stress row 032 retained</div>
                <div id="overflow-row-033" className="overflow-copy overflow-row overflow-row-cold">stress row 033 stable</div>
                <div id="overflow-row-034" className="overflow-copy overflow-row overflow-row-warm">stress row 034 cached</div>
                <div id="overflow-row-035" className="overflow-copy overflow-row overflow-row-cold">stress row 035 measured</div>
                <div id="overflow-row-036" className="overflow-copy overflow-row overflow-row-warm">stress row 036 terminal</div>
                <div id="overflow-scroll-marker-bottom" className="overflow-marker overflow-marker-end">scroll-window-bottom</div>
              </div>
            </div>
          </div>
          <div className="overflow-secondary-column">
            <div id="overflow-scroll-nested" className="overflow-nested">
              <div className="overflow-window-content overflow-nested-content">
                <div className="overflow-marker overflow-marker-nested">nested-scroll-top</div>
                <div className="overflow-copy overflow-row">nested row bravo</div>
                <div className="overflow-copy overflow-row">nested row charlie</div>
                <div className="overflow-copy overflow-row">nested row delta</div>
                <div className="overflow-copy overflow-row">nested row echo</div>
                <div className="overflow-copy overflow-row">nested row foxtrot</div>
                <div className="overflow-copy overflow-row">nested row golf</div>
                <div className="overflow-marker overflow-marker-nested-end">nested-scroll-bottom</div>
              </div>
            </div>
            <div id="overflow-scroll-hidden" className="overflow-hidden overflow-clip-probe">
              <div className="overflow-window-content overflow-hidden-content">
                <div className="overflow-marker overflow-marker-hidden">clip-window-marker</div>
                <div className="overflow-copy overflow-row">hidden overflow tail</div>
                <div className="overflow-copy overflow-row">hidden overflow guard</div>
                <div className="overflow-copy overflow-row">hidden overflow shield</div>
                <div className="overflow-copy overflow-row">hidden overflow clipped row</div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
    </section>
  );
}
