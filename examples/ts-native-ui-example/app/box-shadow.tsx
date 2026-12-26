import { push, type UINode } from "@meedwire/ts-native-ui";

function goBackFromBoxShadow(): void { push("/"); }

export default function BoxShadowPage(): UINode {
  return (
    <section id="scene-boxshadow" className="scene-panel">
      <div className="back-button" onClick={goBackFromBoxShadow}>
        Back
      </div>
      <h2 className="scene-title">Box Shadow Tests</h2>
      <>
        <div className="shadow simple-shadow">Simple Shadow</div>
        <div className="shadow glow-shadow">Glow Effect</div>
        <div className="shadow inset-shadow">Inset Shadow</div>
      </>
    </section>
  );
}
