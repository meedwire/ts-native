import type { UINode } from "@meedwire/ts-native-ui";
import "./app.css";
// The elements of text and of structure with the style they are born with. Compared with Chrome by `bun run test:ui-chrome html-elements`.
export default function App(): UINode {
  return <div className="page">
    <hgroup id="hgroup"><h3 id="title">A title</h3><p id="sub">What comes under it</p></hgroup>
    <p id="words">An <abbr id="abbr" title="Hypertext">HTML</abbr> <abbr id="bare">CSS</abbr> <bdi id="bdi">bdi</bdi> <data id="data" value="42">data</data> <time id="time" dateTime="2026-12-30">today</time> <u id="u">under</u> <output id="output">7</output> <span id="after">end</span></p>
    <p id="empty"><data id="alone" value="hidden" /><span id="next">next</span></p>
    <p id="said"><abbr id="long" className="said" title="Cascading">CSS</abbr></p>
    <search id="search"><span id="in">In a search</span></search>
  </div>;
}
