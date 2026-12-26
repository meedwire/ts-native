import { push, type UINode } from "@meedwire/ts-native-ui";

function goBackFromPositioning(): void { push("/"); }

export default function PositioningPage(): UINode {
  return (
    <section id="scene-positioning" className="scene-panel">
      <div className="back-button" onClick={goBackFromPositioning}>Back</div>
      <h2 className="scene-title">Positioning Tests</h2>
    <>
      <div className="position-container relative-container">
        <div className="position-box relative-box">relative</div>
      </div>
      <div className="position-container absolute-container">
        <div className="position-box absolute-box">absolute</div>
      </div>
    </>
    </section>
  );
}
