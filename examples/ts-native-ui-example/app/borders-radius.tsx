import { push, type UINode } from "@meedwire/ts-native-ui";

function goBackFromBordersRadius(): void { push("/"); }

export default function BordersRadiusPage(): UINode {
  return (
    <section id="scene-borders" className="scene-panel">
      <div className="back-button" onClick={goBackFromBordersRadius}>
        Back
      </div>
      <h2 className="scene-title">Borders & Radius</h2>
      <>
        <div className="radius-row">
          <div className="card radius-uniform">20px</div>
          <div className="card radius-mix">Mix</div>
          <div className="card radius-circle">Circle</div>
          <div className="pill">Pill Shape</div>
        </div>
        <div className="border-solid">solid 3px</div>
        <div className="border-mixed">mixed widths</div>
        <div className="border-background">with background</div>
      </>
    </section>
  );
}
