import { console } from "native:console";
import { push, signal, type UINode } from "@meedwire/ts-native-ui";

const originalDemoTapCount = signal<number>(0);
const originalDemoTapLabel = signal<string>("Tap Me! 0");

function goBackFromOriginalDemo(): void {
  push("/");
}

function tapOriginalDemo(): void {
  const next = originalDemoTapCount.get() + 1;
  originalDemoTapCount.set(next);
  originalDemoTapLabel.set("Tap Me! " + next);
  console.log("NTUI_EVENT_CRASH_GUARD Tap Me! " + next);
}

export default function OriginalDemoPage(): UINode {
  return (
    <section id="scene-original-demo" className="scene-panel">
      <div className="back-button" onClick={goBackFromOriginalDemo}>
        Back
      </div>
      <h2 className="scene-title">Original Demo</h2>
      <>
        <div className="header click-target" onClick={goBackFromOriginalDemo}>
          Click here to return to Menu
        </div>
        <div className="complex-card">
          <div className="complex-card-title">Card Title</div>
          <div className="complex-card-text">
            This is a card body with some text content to demonstrate simple
            layout.
          </div>
        </div>
        <div
          id="original-click-canary"
          className="interactive-box"
          onClick={tapOriginalDemo}
        >
          {originalDemoTapLabel}
        </div>
        <div id="legacy-box-two" className="interactive-box green">
          Box 2
        </div>
        <div className="status-bar">
          <div className="status-icons">
            <div className="status-dot red-bg"></div>
            <div className="status-dot yellow-bg"></div>
            <div className="status-dot green-bg"></div>
          </div>
        </div>
        <div className="footer-actions">
          <div className="footer-btn">Action 1</div>
          <div className="footer-btn">Action 2</div>
        </div>
      </>
    </section>
  );
}
