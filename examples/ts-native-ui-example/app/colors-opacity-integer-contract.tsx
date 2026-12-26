import type { UINode } from "@meedwire/ts-native-ui";

export default function ColorsOpacityIntegerContractPage(): UINode {
  return (
    <div id="colors-opacity-integer-screen">
      <div id="color-solid-row" className="color-row-integer">
        <div id="color-red" className="color-chip" />
        <div id="color-green" className="color-chip" />
        <div id="color-blue" className="color-chip" />
      </div>
      <div id="color-alpha-row" className="color-row-integer">
        <div id="alpha-opaque" className="alpha-chip" />
        <div id="alpha-half" className="alpha-chip" />
        <div id="alpha-transparent" className="alpha-chip" />
      </div>
      <div id="color-border-row">
        <div id="border-current-color" className="border-color-chip" />
        <div id="border-alpha-color" className="border-color-chip" />
      </div>
      <div id="color-text-row">
        <span id="text-primary">Primary</span>
        <span id="text-alpha">Alpha</span>
      </div>
      <div id="after-color-opacity" />
    </div>
  );
}
