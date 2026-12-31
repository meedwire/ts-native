import type { UINode } from "@meedwire/ts-native-ui";
import "./app.css";
// `text-align: justify` and `text-align-last`: in a text of its own, across spans and inline boxes, before a forced break and with an indent.
export default function App(): UINode {
  return <div className="page">
    <p id="plain" className="justify">The quick brown fox jumps over the lazy dog and then it runs far away from all of us.</p>
    <p id="right" className="lastRight">The quick brown fox jumps over the lazy dog and then it runs away.</p>
    <p id="center" className="lastCenter">The quick brown fox jumps over the lazy dog and then it runs away.</p>
    <p id="all" className="lastJustify">The quick brown fox jumps over the lazy dog.</p>
    <p id="one" className="lastJustify">Supercalifragilistic</p>
    <p id="held" className="justify nowrap">No room to stretch here</p>
    <p id="inset" className="justify indent">The quick brown fox jumps over the lazy dog and then it runs away.</p>
    <p id="under" className="justify u">The quick brown fox jumps over the lazy dog and then it runs away.</p>
    <p id="spans" className="justify">The <span id="a" className="blue">quick brown</span> fox <span id="b" className="mark">jumps over the lazy</span> dog and <span id="c">then it</span> runs far away from all of us.</p>
    <p id="broken" className="justify">The quick brown fox jumps<br />over the lazy dog and then it runs far away.</p>
    <p id="endsInSpan" className="justify">The quick brown fox jumps over the lazy dog and <span id="d" className="mark">then it runs away</span></p>
    <p id="lines" className="justify kept">{"The quick brown fox jumps over the lazy dog\nand then it runs far away from all of us."}</p>
  </div>;
}
