import { push, type UINode } from "@meedwire/ts-native-ui";

function goBackFromAdvancedLayout(): void { push("/"); }

export default function AdvancedLayoutPage(): UINode {
  return (
    <section id="scene-advanced" className="scene-panel">
      <div className="back-button" onClick={goBackFromAdvancedLayout}>
        Back
      </div>
      <h2 className="scene-title">Advanced Layout Tests</h2>
      <>
        <div className="advanced minmax-width">min/max width</div>
        <div className="advanced minmax-height">min/max height</div>
        <div className="advanced aspect-ratio-box">16:9 ratio</div>
      </>
    </section>
  );
}
