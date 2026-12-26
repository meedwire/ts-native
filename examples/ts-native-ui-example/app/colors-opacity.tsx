import { push, type UINode } from "@meedwire/ts-native-ui";

function goBackFromColorsOpacity(): void { push("/"); }

export default function ColorsOpacityPage(): UINode {
  return (
    <section id="scene-colors" className="scene-panel">
      <div className="back-button" onClick={goBackFromColorsOpacity}>Back</div>
      <h2 className="scene-title">Colors & Opacity Staged Tests</h2>
    <>
      <div className="color-row">
        <div className="swatch swatch-red" />
        <div className="swatch swatch-green" />
        <div className="swatch swatch-blue" />
        <div className="swatch swatch-orange" />
        <div className="swatch swatch-purple" />
      </div>
      <div className="colored-text">Colored Text</div>
      <div className="opacity-box">opacity: 0.5</div>
    </>
    </section>
  );
}
