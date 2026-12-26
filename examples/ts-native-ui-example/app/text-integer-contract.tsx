import type { UINode } from "@meedwire/ts-native-ui";

export default function TextIntegerContractPage(): UINode {
  return (
    <div id="text-integer-screen">
      <div id="text-integer-title">Text Integer 300x300</div>
      <div id="text-integer-card">
        <div id="text-line-one">Line 16 / 20</div>
        <div id="text-line-two">Line 18 / 24</div>
        <div id="text-run-row">
          <span id="text-run-label">Runs</span>
          <span id="text-run-value">300</span>
        </div>
        <div id="text-metric-row">
          <span id="text-metric-left">x 12</span>
          <span id="text-metric-right">w 120</span>
        </div>
      </div>
      <div id="text-integer-footer">Computed style text uses px values</div>
    </div>
  );
}
