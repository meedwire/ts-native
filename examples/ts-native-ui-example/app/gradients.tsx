import { push, type UINode } from "@meedwire/ts-native-ui";

function goBackFromGradients(): void { push("/"); }

export default function GradientsPage(): UINode {
  return (
    <section id="scene-gradients" className="scene-panel">
      <div className="back-button" onClick={goBackFromGradients}>Back</div>
      <h2 className="scene-title">Gradient Tests</h2>
    <>
      <div className="gradient gradient-bottom">Linear Gradient</div>
      <div className="gradient gradient-angle">45deg Gradient</div>
      <div className="gradient gradient-rainbow">Rainbow</div>
      <div className="gradient gradient-radial">Radial</div>
    </>
    </section>
  );
}
