import type { UINode } from "@meedwire/ts-native-ui";

export default function DimensionsIntegerContractPage(): UINode {
  return (
    <div id="dimensions-integer-screen">
      <div id="fixed">Fixed</div>
      <div id="zero-case"><div id="zero-box" /></div>
      <div id="percent-full"><div id="percent-full-child" /></div>
      <div id="percent-padded"><div id="percent-padded-child" /></div>
      <div id="height-full"><div id="height-full-child" /></div>
      <div id="percent-half"><div id="percent-half-child" /></div>
      <div id="viewport-units" />
      <div id="padding-one"><div id="padding-one-child" /></div>
      <div id="padding-two"><div id="padding-two-child" /></div>
      <div id="padding-three"><div id="padding-three-child" /></div>
      <div id="padding-four"><div id="padding-four-child" /></div>
      <div id="padding-sides"><div id="padding-sides-child" /></div>
      <div id="padding-percent"><div id="padding-percent-child" /></div>
      <div id="margin-one" />
      <div id="margin-two" />
      <div id="margin-three" />
      <div id="margin-four" />
      <div id="margin-sides" />
      <div id="margin-percent" />
      <div id="content-box"><div id="content-box-child" /></div>
      <div id="border-box"><div id="border-box-child" /></div>
      <div id="minmax-case">
        <div id="min-width-box" />
        <div id="max-width-box" />
        <div id="min-percent-box" />
        <div id="max-percent-box" />
        <div id="min-wins-box" />
        <div id="min-height-box" />
        <div id="max-height-box" />
      </div>
      <div id="auto-width-box" />
      <div id="auto-height-block">
        <div id="auto-height-a" />
        <div id="auto-height-b" />
      </div>
      <div id="auto-text">Text</div>
      <div id="auto-flex">
        <div id="auto-flex-child">
          <span id="auto-flex-a" />
          <span id="auto-flex-b" />
        </div>
      </div>
      <div id="overflow-parent"><div id="overflow-child" /></div>
      <div id="nested-outer"><div id="nested-inner"><div id="nested-leaf" /></div></div>
      <div id="after-nested" />
    </div>
  );
}
