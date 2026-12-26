import type { UINode } from "@meedwire/ts-native-ui";

export default function FlexLayoutIntegerContractPage(): UINode {
  return (
    <div id="screen">
      <div id="int-row" className="case"><span id="row-a" className="row-cell">A</span><span id="row-b" className="row-cell">B</span><span id="row-c" className="row-cell">C</span></div>
      <div id="int-column" className="case"><span id="column-a" className="column-cell">A</span><span id="column-b" className="column-cell">B</span><span id="column-c" className="column-cell">C</span></div>
      <div id="justify-start" className="case justify-case"><span id="start-a" className="jcell">1</span><span id="start-b" className="jcell">2</span><span id="start-c" className="jcell">3</span></div>
      <div id="justify-center" className="case justify-case"><span id="center-a" className="jcell">1</span><span id="center-b" className="jcell">2</span><span id="center-c" className="jcell">3</span></div>
      <div id="justify-end" className="case justify-case"><span id="end-a" className="jcell">1</span><span id="end-b" className="jcell">2</span><span id="end-c" className="jcell">3</span></div>
      <div id="justify-between" className="case justify-case"><span id="between-a" className="jcell">1</span><span id="between-b" className="jcell">2</span><span id="between-c" className="jcell">3</span></div>
      <div id="justify-around" className="case justify-case"><span id="around-a" className="jcell">1</span><span id="around-b" className="jcell">2</span><span id="around-c" className="jcell">3</span></div>
      <div id="justify-evenly" className="case justify-case"><span id="evenly-a" className="jcell">1</span><span id="evenly-b" className="jcell">2</span><span id="evenly-c" className="jcell">3</span></div>
      <div id="align-start" className="case align-case"><span id="align-start-a" className="align-cell">A</span><span id="align-start-b" className="align-cell">B</span><span id="align-start-c" className="align-cell">C</span></div>
      <div id="align-center" className="case align-case"><span id="align-center-a" className="align-cell">A</span><span id="align-center-b" className="align-cell">B</span><span id="align-center-c" className="align-cell">C</span></div>
      <div id="align-end" className="case align-case"><span id="align-end-a" className="align-cell">A</span><span id="align-end-b" className="align-cell">B</span><span id="align-end-c" className="align-cell">C</span></div>
      <div id="align-stretch" className="case align-case"><span id="stretch-a" className="stretch-cell">A</span><span id="stretch-b" className="stretch-cell">B</span><span id="stretch-c" className="stretch-cell">C</span></div>
      <div id="align-self-row" className="case"><span id="self-start" className="align-cell">S</span><span id="self-center" className="align-cell">C</span><span id="self-end" className="align-cell">E</span></div>
      <div id="grow-row" className="case"><span id="grow-one" className="grow-cell">1</span><span id="grow-two" className="grow-cell">2</span><span id="grow-fixed" className="grow-cell">F</span></div>
      <div id="shrink-row" className="case"><span id="shrink-a" className="shrink-cell">1</span><span id="shrink-b" className="shrink-cell">2</span><span id="shrink-c" className="shrink-cell">3</span></div>
      <div id="wrap-row" className="case"><span id="wrap-a" className="wrap-cell">1</span><span id="wrap-b" className="wrap-cell">2</span><span id="wrap-c" className="wrap-cell">3</span><span id="wrap-d" className="wrap-cell">4</span></div>
      <div id="axis-gap-row" className="case"><span id="axis-a" className="wrap-cell axis-cell">1</span><span id="axis-b" className="wrap-cell axis-cell">2</span><span id="axis-c" className="wrap-cell axis-cell">3</span><span id="axis-d" className="wrap-cell axis-cell">4</span></div>
      <div id="order-row" className="case"><span id="order-first" className="order-cell">1</span><span id="order-second" className="order-cell">2</span><span id="order-third" className="order-cell">3</span></div>
      <div id="nested-row" className="case"><span id="nested-aside">A</span><div id="nested-body"><span id="nested-title">T</span><span id="nested-copy">C</span></div></div>
      <div id="auto-margin-row" className="case"><span id="auto-left" className="auto-cell">L</span><span id="auto-push" className="auto-cell">P</span><span id="auto-right" className="auto-cell">R</span></div>
      <div id="row-reverse-row" className="case reverse-case"><span id="row-reverse-a" className="reverse-cell">A</span><span id="row-reverse-b" className="reverse-cell">B</span><span id="row-reverse-c" className="reverse-cell">C</span></div>
      <div id="column-reverse-row" className="case column-reverse-case"><span id="column-reverse-a" className="reverse-cell">A</span><span id="column-reverse-b" className="reverse-cell">B</span><span id="column-reverse-c" className="reverse-cell">C</span></div>
      <div id="wrap-reverse-row" className="case wrap-reverse-case"><span id="wrap-reverse-a" className="wrap-cell">1</span><span id="wrap-reverse-b" className="wrap-cell">2</span><span id="wrap-reverse-c" className="wrap-cell">3</span><span id="wrap-reverse-d" className="wrap-cell">4</span></div>
      <div id="minmax-width-row" className="case minmax-width-case"><span id="min-width-cell" className="minmax-width-cell">N</span><span id="max-width-cell" className="minmax-width-cell">X</span></div>
      <div id="minmax-height-row" className="case minmax-height-case"><span id="min-height-cell" className="minmax-height-cell">N</span><span id="max-height-cell" className="minmax-height-cell">X</span></div>
      <div id="flex-one-row" className="case flex-one-case"><span id="flex-one-a" className="flex-one-cell">1</span><span id="flex-one-b" className="flex-one-cell">1</span><span id="flex-one-fixed" className="flex-one-cell">F</span></div>
      <div id="child-growth" className="case"><span id="child-one" className="child-cell">1</span><span id="child-two" className="child-cell">2</span><span id="child-three" className="child-cell">3</span></div>
      <div id="after-growth" />
    </div>
  );
}

export { FlexLayoutIntegerContractPage };
