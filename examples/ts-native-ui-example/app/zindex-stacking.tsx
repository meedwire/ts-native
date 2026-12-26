import { push, type UINode } from "@meedwire/ts-native-ui";

function goBackFromZIndexStacking(): void { push("/"); }

export default function ZIndexStackingPage(): UINode {
  return (
    <section id="scene-zindex" className="scene-panel">
      <div className="back-button" onClick={goBackFromZIndexStacking}>Back</div>
      <h2 className="scene-title">Z-Index Tests</h2>
    <>
      <div className="stack-container">
        <div className="stack-box z-one">z:1</div>
        <div className="stack-box z-three">z:3</div>
        <div className="stack-box z-two">z:2</div>
      </div>
    </>
    </section>
  );
}
