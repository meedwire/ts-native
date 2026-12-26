import { push, type UINode } from "@meedwire/ts-native-ui";

function goBackFromFlexRowTests(): void { push("/"); }

export default function FlexRowTestsPage(): UINode {
  return (
    <section id="scene-android-flex-row-asset" className="scene-panel">
      <div className="back-button" onClick={goBackFromFlexRowTests}>Back</div>
      <h2 className="scene-title">Flex Row Tests</h2>
    <>
      <div className="section-label">Justify: Flex-Start</div>
      <div className="asset-flex-row justify-start">
        <div className="asset-box cyan"></div>
        <div className="asset-box cyan-dark"></div>
        <div className="asset-box cyan-deep"></div>
      </div>
      <div className="section-label">Justify: Center</div>
      <div className="asset-flex-row justify-center">
        <div className="asset-box red"></div>
        <div className="asset-box red-dark"></div>
      </div>
      <div className="section-label">Justify: Space-Between</div>
      <div className="asset-flex-row space-between">
        <div className="asset-box green"></div>
        <div className="asset-box green-dark"></div>
        <div className="asset-box green-deep"></div>
      </div>
    </>
    </section>
  );
}
