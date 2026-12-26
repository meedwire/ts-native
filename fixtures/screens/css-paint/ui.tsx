import { signal, type UINode } from "@meedwire/ts-native-ui";
import "./app.css";
// How each value of CSS is painted, a page for each subject. Compared with Chrome by `bun run test:ui-chrome css-paint`.
const subjects = ["inherit", "edges", "lines", "gradients", "made", "shapes", "elements", "folds"];
const taken = ["border", "background", "gradient", "radius", "shadow", "outline", "opacity", "transform", "image-size", "ink", "chain", "none"];
const edges = ["double", "groove", "ridge", "inset", "outset"], widths = ["w1", "w2", "w3", "w4", "w5", "w8", "w12"];
const odd = ["corners", "corners groove", "corners ridge", "corners inset", "faint", "faint groove", "colors", "mixed", "uneven", "uneven groove", "dark groove", "darkest ridge", "bright outset", "white inset", "one", "filled", "filled groove", "turned"];
const lines = ["double", "dotted", "dashed", "wavy"], places = ["under", "over", "through"], thicknesses = ["", "t2", "t3", "t4", "t5", "large"];
const lineOdd = ["under t3", "under t26", "under t03", "under tem", "under tpart", "under tfont", "under off5", "under off0 t4", "under offhalf", "under offup", "under offpart", "over t4", "through t5", "over large", "every double", "wavy under own-color", "wavy under faint-ink", "dotted under glow", "wavy under glow", "wavy under off5", "dashed under off5 t3"];
const turns = 26;
const page = signal("inherit");
function Inherit(): UINode {
  return (
    <div className="page">
      {taken.map((name) => (
        <div key={name} className="cell"><div className={"giver give-" + name}><div className={"taker take-" + name}><div className={"last last-" + name} /></div></div></div>
      ))}
    </div>
  );
}
function Edges(): UINode {
  return (
    <div className="page">
      {edges.map((style) => widths.map((wide) => <div key={style + wide} className={"edge " + style + " " + wide} />))}
      {odd.map((name) => <div key={name} className={"edge big " + name} />)}
    </div>
  );
}
function Lines(): UINode {
  return (
    <div className="page texts">
      {lines.map((style) => places.map((place) => thicknesses.map((thick) => <span key={style + place + thick} className={"line " + style + " " + place + " " + thick}>Line it</span>)))}
      {lineOdd.map((name) => <span key={name} className={"line " + name}>Line it</span>)}
      <p className="wavy under off5 para">A line that <b>is taken</b> by what is <i className="large">inside</i> it and goes to the next one</p>
    </div>
  );
}
function Gradients(): UINode {
  return <div className="page">{Array.from({ length: turns }, (_, i) => <div key={i} className={"cell ramp ramp-" + (i + 1)} />)}</div>;
}
const made = ["badge", "quote", "arrow", "ribbon", "overlay", "stripe", "check", "dots", "tip", "raised", "under", "steps"];
function Made(): UINode {
  return (
    <div className="page texts">
      {made.map((name) => <div key={name} className="cell"><div className={"maker make-" + name}>Words</div></div>)}
      <p className="para make-marks">Text with <span className="link">a link</span> and <b className="new">something</b> new that goes on to the next line</p>
      <div className="row">{["one", "two", "three"].map((name) => <span key={name} className="crumb">{name}</span>)}</div>
      <input type="checkbox" className="switch" /><input type="checkbox" checked className="switch" />
    </div>
  );
}
const shapes = ["inset", "sides", "rounded", "corners", "reduced", "circle", "place", "far", "percent", "shadow", "outside", "turned", "both", "gone", "faded"];
function Shapes(): UINode {
  return (
    <div className="page texts">
      {shapes.map((name) => <div key={name} className="cell"><div className={"shaped cut-" + name}><i className="in" /><i className="out" /></div></div>)}
      <div className="cell"><p className="lines">ab <span className="cut-word">cccc dddd eeee</span></p></div>
    </div>
  );
}
function Elements(): UINode {
  return (
    <div className="page texts">
      <div className="stage"><dialog open>In the middle</dialog></div>
      <div className="stage"><dialog open className="styled"><b>Bold</b> and wide</dialog><dialog>Not there</dialog></div>
      <figure><i className="block" /><figcaption>What it is</figcaption></figure>
      <p className="para">Some words with <a href="/orders">a link of the browser</a> and one <a href="https://example.com/" className="own">of the app</a> and <a>a place</a>. <a href="/"><b>All</b> of it</a></p>
      <div className="bars">
        <progress value={0.5} /><progress value={0} /><progress value={7} max={7} /><progress value={0.3} className="tall" /><progress value={0.5} className="square" /><progress value={0.4} className="bare" />
        <meter value={0.6} /><meter value={0.2} low={0.3} high={0.8} optimum={0.9} /><meter value={5} max={10} low={3} high={8} optimum={9} /><meter value={0.6} className="tall" />
        <meter value={0.6} className="bare" /><meter value={0.5} low={0.3} high={0.8} optimum={0.9} className="square" /><meter value={0.1} low={0.3} high={0.8} optimum={0.9} className="square" /><meter value={0} className="bare" />
      </div>
      <fieldset disabled><input type="checkbox" checked /><input type="radio" /><button className="field">Off</button></fieldset><fieldset><input type="checkbox" checked /><button className="field">On</button></fieldset>
      <p hidden>Not there</p><p hidden className="block">There</p>
    </div>
  );
}
function Folds(): UINode {
  return (
    <div className="page folds">
      <details><summary>Closed</summary>Not there <b>at all</b><p>Nor this</p></details>
      <details open><summary>Open</summary>Loose words <b>and bold</b><p>And a paragraph</p></details>
      <details id="fold"><summary id="head">By a person</summary><div className="block" />After it</details>
      <details open className="large"><summary>Large</summary><details><summary>Inside</summary>No</details></details>
      <details className="bare-list"><summary>No triangle</summary>No</details>
      <details open className="row"><summary><b>A row</b><span>without it</span></summary>Yes</details>
      <details><summary><h3>A title</h3></summary>No</details>
      <details><summary><b>Bold</b> first</summary>No</details>
      <details open><summary className="wide">A long name for what is inside of this one, in two lines</summary></details>
    </div>
  );
}
export default function App(): UINode {
  return (
    <div id="root">
      <div id="nav">{subjects.map((name) => <div key={name} id={"nav-" + name} className="tab" onClick={() => page.set(name)} />)}</div>
      {page.get() === "edges" ? <Edges /> : page.get() === "lines" ? <Lines /> : page.get() === "gradients" ? <Gradients /> : page.get() === "made" ? <Made /> : page.get() === "shapes" ? <Shapes /> : page.get() === "elements" ? <Elements /> : page.get() === "folds" ? <Folds /> : <Inherit />}
    </div>
  );
}
