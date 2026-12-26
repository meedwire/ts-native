import { push, type UINode } from "@meedwire/ts-native-ui";

function goBackFromDimensions(): void { push("/"); }

export default function DimensionsPage(): UINode {
  return (
    <section id="scene-dimensions" className="scene-panel">
      <div className="back-button" onClick={goBackFromDimensions}>Back</div>
      <h2 className="scene-title">Dimensions Tests</h2>
    <>
      <div id="dimensions-fixed" className="dimension-fixed">150x100px</div>
      <div id="dimensions-padding" className="dimension-padding">padding: 20px</div>
      <div id="dimensions-margin" className="dimension-margin">margin: 20px</div>
      <div id="dimensions-border-box" className="dimension-border-box">box-sizing: border-box</div>
    </>
    </section>
  );
}
