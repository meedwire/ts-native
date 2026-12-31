import type { UINode } from "@meedwire/ts-native-ui";
import "./app.css";
// Where a <wbr> lets a line break. Compared with Chrome by `bun run test:ui-chrome html-wbr`.
export default function App(): UINode {
  return <div className="page">
    <div id="word" className="narrow">super<wbr />califragilistico<wbr />expialidoso</div>
    <div id="fits">uma<wbr />linha<wbr />so</div>
    <div id="spans" className="narrow"><span id="a">aaaaaaaaaa</span><wbr /><span id="b">bbbbbbbbbb</span></div>
    <div id="nowrap" className="narrow keep">sem<wbr />quebrar<wbr />mesmo<wbr />assim</div>
    <div id="pre" className="narrow pre">antes<wbr />depois<wbr />final</div>
    <div id="edges" className="narrow"><wbr />comeco<wbr /><wbr />fimfimfimfim<wbr /></div>
    <div id="row" className="row"><span>um</span><wbr /><span id="right">dois</span></div>
    <div id="shrink" className="shrink">abcdef<wbr />ghijkl</div>
  </div>;
}
