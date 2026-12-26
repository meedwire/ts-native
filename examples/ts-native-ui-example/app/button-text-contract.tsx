import type { UINode } from "@meedwire/ts-native-ui";

export default function ButtonTextContractPage(): UINode {
  return (
    <section id="button-text-contract-screen" className="scene-panel">
      <h2 className="scene-title">Button Text Contract</h2>
      <div id="button-text-contract-row">
        <div id="short-action" className="toolbar-button">Back</div>
        <div id="wide-action" className="toolbar-button primary">Back to accounts</div>
        <div id="narrow-action" className="toolbar-button">Narrow</div>
      </div>
    </section>
  );
}
