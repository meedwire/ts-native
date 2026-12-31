import { signal, type UINode } from "@meedwire/ts-native-ui";
import "./app.css";
// The quotes of <q>: two levels, and what the page says in their place. Compared with Chrome by `bun run test:ui-chrome html-quotes`.
const loud = signal(false);
export default function App(): UINode {
  return <div className={loud.get() ? "page loud" : "page"}>
    <p id="quotes">He said <q id="outer">1 <q id="inner">1 <q id="third">1</q> 1</q> 1</q> <span id="after">and left</span></p>
    <p id="said"><q id="own" className="angles">angles</q> <span id="next">next</span></p>
    <p id="none"><q id="bare" className="bare">bare</q> <span id="last">last</span></p>
    <button id="toggle" onClick={() => { loud.set(!loud.get()); }}>Toggle</button>
  </div>;
}
