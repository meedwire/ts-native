import { push, type UINode } from "@meedwire/ts-native-ui";

function goBackFromCombinedEffects(): void { push("/"); }

export default function CombinedEffectsPage(): UINode {
  return (
    <section id="scene-combined" className="scene-panel">
      <div className="back-button" onClick={goBackFromCombinedEffects}>Back</div>
      <h2 className="scene-title">Combined Effects Tests</h2>
    <>
      <div className="combined gradient-card">Gradient Card</div>
      <div className="combined elevated-button">Elevated Button</div>
      <div className="complex-card">
        <div className="complex-card-title">Card Title</div>
        <div className="complex-card-text">This card combines multiple CSS properties for a modern look.</div>
      </div>
    </>
    </section>
  );
}
