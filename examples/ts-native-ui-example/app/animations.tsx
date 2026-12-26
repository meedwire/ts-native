import { push, type UINode } from "@meedwire/ts-native-ui";

function goBackFromAnimations(): void { push("/"); }

export default function AnimationsPage(): UINode {
  return (
    <section id="scene-animations" className="scene-panel">
      <div className="back-button" onClick={goBackFromAnimations}>Back</div>
      <h2 className="scene-title">Animation Tests</h2>
    <>
      <div className="animation transition-box">Transition</div>
      <div className="animation pulse-box">Animation</div>
    </>
    </section>
  );
}
