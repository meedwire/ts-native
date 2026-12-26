import { push, type UINode } from "@meedwire/ts-native-ui";

function goBackFromTransforms(): void { push("/"); }

export default function TransformsPage(): UINode {
  return (
    <section id="scene-transforms" className="scene-panel">
      <div className="back-button" onClick={goBackFromTransforms}>Back</div>
      <h2 className="scene-title">Transform Tests</h2>
    <>
      <div className="transform translate-box">Translate</div>
      <div className="transform rotate-box">Rotate</div>
      <div className="transform scale-box">Scale</div>
      <div className="transform skew-box">Skew</div>
    </>
    </section>
  );
}
