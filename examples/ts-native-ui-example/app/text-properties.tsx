import { push, type UINode } from "@meedwire/ts-native-ui";

function goBackFromTextProperties(): void { push("/"); }

export default function TextPropertiesPage(): UINode {
  return (
    <section id="scene-text" className="scene-panel">
      <div className="back-button" onClick={goBackFromTextProperties}>Back</div>
      <h2 className="scene-title">Text Properties Tests</h2>
    <>
      <div className="text-size-group">
        <div className="font-size-12">Font size: 12px</div>
        <div className="font-size-16">Font size: 16px</div>
        <div className="font-size-20">Font size: 20px</div>
        <div className="font-size-24">Font size: 24px</div>
        <div className="font-size-32">Font size: 32px</div>
        <div className="bold-text">Bold Text</div>
      </div>
      <div className="align-left">Left aligned</div>
      <div className="align-center-text">Center aligned</div>
      <div className="align-right">Right aligned</div>
    </>
    </section>
  );
}
