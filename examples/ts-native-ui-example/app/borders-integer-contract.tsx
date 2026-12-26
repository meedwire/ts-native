import type { UINode } from "@meedwire/ts-native-ui";

export default function BordersIntegerContractPage(): UINode {
  return (
    <div id="borders-integer-screen">
      <div id="border-uniform">
        <div id="border-uniform-child" />
      </div>
      <div id="border-box-inset">
        <div id="border-box-inset-child" />
      </div>
      <div id="border-content-box">
        <div id="border-content-box-child" />
      </div>
      <div id="radius-integer-row">
        <div id="radius-zero">Zero</div>
        <div id="radius-small">Small</div>
        <div id="radius-large">Large</div>
      </div>
      <div id="radius-pill">Pill</div>
      <div id="nested-border-outer">
        <div id="nested-border-inner">
          <div id="nested-border-leaf" />
        </div>
      </div>
      <div id="after-border-case" />
    </div>
  );
}
