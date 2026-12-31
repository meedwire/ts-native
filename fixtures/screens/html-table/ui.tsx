import type { UINode } from "@meedwire/ts-native-ui";
import "./app.css";
const Box = (p: { size?: string }): UINode => <div className={`box ${p.size ?? ""}`} />;
// Tables: how wide the columns are, how tall the rows, the space between the cells, where their contents go and the style they are born with. Compared
// with Chrome by `bun run test:ui-chrome html-table`.
export default function App(): UINode {
  return <div className="page">
    <table id="born"><thead><tr id="born-row"><th id="born-th">Name</th><th>Amount in total</th></tr></thead><tbody><tr><td id="born-td">Coffee beans</td><td>12</td></tr><tr><td>Tea</td><td>1,250</td></tr></tbody></table>
    <table id="order"><tfoot id="foot"><tr><td>foot</td></tr></tfoot><tbody id="body1"><tr><td>body</td></tr></tbody><thead id="head"><tr><td>head</td></tr></thead><tbody id="body2"><tr><td>again</td></tr></tbody></table>
    <table id="wraps" className="lined"><tbody><tr><td id="wraps-a">A long text that does not fit in one line of the page and so it wraps in its cell</td><td id="wraps-b">Another text, half of it or so</td><td>1</td></tr></tbody></table>
    <table id="percent" className="wide none"><tbody><tr><td id="pc-a" className="w120"><Box /></td><td id="pc-b" className="p20"><Box size="b20" /></td><td id="pc-c" /><td id="pc-d" /></tr></tbody></table>
    <table id="over" className="wide none"><tbody><tr><td id="ov-a" className="p70"><Box /></td><td id="ov-b" className="p70"><Box /></td></tr></tbody></table>
    <table id="edges" className="wide none"><tbody><tr><td id="ed-a" className="p25"><Box /></td><td id="ed-b"><Box size="b100" /></td><td id="ed-c"><Box size="b20" /></td></tr></tbody></table>
    <table id="calc" className="wide none"><tbody><tr><td id="ca-a" className="calc"><Box /></td><td id="ca-b"><Box size="b20" /></td></tr></tbody></table>
    <table id="fills" className="lined"><tbody><tr><td id="fi-a" className="p20"><Box /></td><td id="fi-b"><Box /></td></tr></tbody></table>
    <table id="limits" className="lined"><tbody><tr><td id="li-a" className="small"><Box /></td><td id="li-b" className="min">a</td><td id="li-c" className="max">some words that wrap</td></tr></tbody></table>
    <table id="spaced" className="apart lined"><tbody id="spaced-body"><tr id="spaced-row"><td>one</td><td>two</td></tr><tr id="spaced-empty" /><tr><td>three</td></tr></tbody></table>
    <table id="zebra" className="zebra"><tbody><tr id="ze-row"><td id="ze-a">under</td><td className="plain">over</td></tr><tr><td>one more</td></tr></tbody></table>
    <table id="aligned" className="lined tall"><tbody><tr><td className="top"><div id="al-top">top</div></td><td className="middle"><div id="al-middle">middle</div></td><td className="bottom"><div id="al-bottom">bottom</div></td><td className="base"><div id="al-base">base</div></td><td className="base big"><div id="al-big">Big</div></td></tr></tbody></table>
    <table id="text" className="lined"><tbody><tr><td><Box /><Box /><Box /></td><td id="text-born">born</td><td className="top" id="text-top">top</td><td className="bottom">end <b id="text-bold">bold</b></td></tr></tbody></table>
    <table id="tall" className="h160 none"><thead><tr id="tall-head"><td>head</td></tr></thead><tbody id="tall-a"><tr id="tall-1"><td className="h20">px</td></tr><tr id="tall-2"><td>one</td></tr><tr id="tall-3"><td><Box /><Box /><Box /></td></tr></tbody><tbody id="tall-b"><tr><td>two</td></tr></tbody></table>
    <table id="half" className="h160"><tbody><tr id="half-1" className="h50"><td><div id="half-in" className="half" /></td></tr><tr id="half-2"><td>rest</td></tr></tbody></table>
    <div id="made" className="table"><div className="row"><div id="made-a" className="cell">made</div><div id="made-b" className="cell">of divs</div></div><div className="row"><div className="cell">second row</div></div></div>
    <div id="cells" className="table fixed"><div id="cells-a" className="cell">straight in</div><div id="cells-b" className="cell middle">the table</div></div>
    <div id="loose" className="table"><div id="loose-a">First line</div><div id="loose-b">Second longer line</div></div>
    <div id="mixed" className="table"><div className="cell">cell</div><div id="mixed-a">first</div><div id="mixed-b">second</div><div className="cell">end</div></div>
    <div id="words" className="table fixed">Only words in the table, and they wrap</div>
    <p id="line">Before <span id="inline" className="inline"><span className="row"><span id="inline-a" className="cell">in</span><span className="cell">line</span></span></span> after</p>
    <table id="center" className="center"><tbody><tr><td>in the center</td></tr></tbody></table>
    <div id="flex" className="flex"><table id="flex-a" className="lined"><tbody><tr><td id="flex-in">stretched</td></tr></tbody></table><table id="flex-b" className="lined grow"><tbody><tr><td>grows</td><td>too</td></tr></tbody></table><Box /></div>
    <table id="nested" className="lined"><tbody><tr><td><table id="inner"><tbody><tr><td id="inner-a">inside</td><td>of it</td></tr></tbody></table></td><td id="nested-b">beside</td></tr></tbody></table>
    <table id="moved" className="lined"><tbody><tr><td id="moved-a" className="moved">moved</td><td className="gone">gone</td><td id="moved-b" className="holder"><div>pin</div><div id="pin" className="pin" /></td></tr><tr className="gone"><td>a very long text that is not there</td></tr></tbody></table>
    <table id="left" className="full left"><thead><tr><th id="left-th">At the left</th><th>too</th></tr></thead><tbody><tr><td>and the rest of the line under it</td><td>1</td></tr></tbody></table>
    <table id="nothing" className="lined" />
    <table id="empty" className="lined"><tbody id="empty-body"><tr id="empty-row" /></tbody></table>
  </div>;
}
