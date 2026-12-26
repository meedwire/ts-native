import { signal, type UINode } from "@meedwire/ts-native-ui";
import "./app.css";
// O que so da para conferir olhando: cores de todos os espacos e as propriedades de transformacao. Comparado ao Chrome por
// `bun run test:ui-chrome css-look`.
const colors = ["oklab", "oklch", "lab", "lch", "hwb", "p3", "mix", "mix-ok", "mix-hue", "from-rgb", "from-oklch", "faded"];
const moves = ["translate", "translate-one", "rotate", "scale", "scale-two", "all", "with-transform", "none"];
const lines = ["one", "two", "three", "four", "thin", "short", "tight"];
const styles = ["dashed", "dotted"];
const page = signal("looks");
function Lines(): UINode {
  return (
    <div id="lines">
      {styles.map((style) => (
        <div key={style} className="row">
          {lines.map((name) => <div key={name} className={"edge " + style + " " + name} />)}
          {lines.map((name) => <div key={name} className={"edge round " + style + " " + name} />)}
        </div>
      ))}
      <div className="row">
        <div className="edge under" /><div className="edge mixed" /><div className="edge ring" /><div className="edge ring round" /><div className="edge pill" /><div className="edge fade" />
      </div>
    </div>
  );
}
function Looks(): UINode {
  return (
    <div id="looks">
      <div className="row">{colors.map((name) => <div key={name} className={"chip " + name} />)}</div>
      <div className="row">{moves.map((name) => <div key={name} className="slot"><div className={"box " + name} /></div>)}</div>
      <div className="text">
        <p>Dash – and — “quoted” ‘one’ 1…2 †‡</p>
        <p className="dots">A single line that is too long</p>
        <p className="dots pad">Another one inside a padding</p>
        <p className="dots">Mixed <b>bold</b> and then some more</p>
        <p className="dots">Fits <b>right</b> here, <u>underlined end</u></p>
        <p className="dots">It fits</p>
        <p className="clip pad">Clipped without any mark</p>
        <p className="dots slim">Wide</p>
        <p className="clamp">Two lines at most, and what is left of the text goes away in an ellipsis.</p>
        <p className="clamp">Two lines at most, <b>and what is left</b> of the text goes <u>away in an</u> ellipsis.</p>
        <p className="clamp">Short one.</p>
        <p className="clamp pad">With a padding below, where the third line of it would be seen.</p>
        <p className="dots center">Centered, and wider than there is room for</p>
        <p className="low">Low box</p>
        <p><mark>Mark</mark> <s>gone</s> x<sup>2</sup> H<sub>2</sub>O <ins>new</ins></p>
      </div>
      <div className="card on"><div className="inner" /><p className="note">Nested</p></div>
    </div>
  );
}
const layers = ["tile", "once", "across", "down", "round", "space", "middle", "corner", "twice", "sized", "percent", "contain", "cover", "photo", "free", "fixed", "over", "stack", "stack2", "plain", "content", "pad", "borders", "clipcolor", "pill", "turned", "data", "tiles", "gradient"];
function Layers(): UINode {
  return <div id="layers">{layers.map((name) => <div key={name} className={"bg " + name} />)}</div>;
}
function Type(): UINode {
  return (
    <div id="type">
      <p className="mont">1111 0:17 R$ 71,10</p>
      <p className="mont even">1111 0:17 R$ 71,10</p>
      <p className="mont even"><span className="odd">1111</span> 1111 <b>117</b></p>
      <p className="even">1111 0:17 R$ 71,10</p>
    </div>
  );
}
const glows = ["hard", "soft", "far", "wide", "two", "none", "em", "deep"];
function Glows(): UINode {
  return (
    <div id="glows">
      {glows.map((name) => <p key={name} className={"glow " + name}>Shadow {name} 123</p>)}
      <p className="glow soft">Has <b>bold</b> and <span className="none">none</span></p>
      <p className="glow line">Under a line</p>
      <p className="glow dots two">A single line that is too long for the box</p>
      <div className="glow slab"><p>Inside a slab, on two lines of text</p></div>
      <div className="glow big">Big</div>
    </div>
  );
}
function Cuts(): UINode {
  return (
    <div id="cuts">
      <p className="cut word">A Donaudampfschifffahrtsgesellschaft b</p>
      <p className="cut word">see Donaudampf<b>schifffahrts</b>gesellschaft ok</p>
      <p className="cut all">A Donaudampfschifffahrtsgesellschaft b</p>
      <p className="cut word wide">Donaudampfschifffahrt</p>
      <p className="cut word right">to Donaudampfschifffahrt</p>
      <pre className="cut wrap">{"one   two    three  four\n  five  six   \n\nseven eight nine"}</pre>
      <pre className="cut wrap right">{"one   two    three  four   \nfive   "}</pre>
      <p className="cut word two">A Donaudampfschifffahrtsgesellschaft b</p>
      <p className="cut link">https://example.com/a/very/long/path?with=query&amp;and=more</p>
    </div>
  );
}
function Dashes(): UINode {
  return (
    <div id="dashes">
      <svg className="dash" width="200" height="120" viewBox="0 0 200 120">
        <path d="M10 10H190V50H10Z" fill="none" stroke="#2563eb" stroke-width="3" stroke-dasharray="12 6" />
        <path d="M10 80C60 40 140 120 190 80" fill="none" stroke="#dc2626" strokeWidth="4" strokeLinecap="round" strokeDasharray="1 9" />
        <line x1="10" y1="110" x2="190" y2="110" stroke="currentColor" stroke-width="2" stroke-dasharray="10" stroke-dashoffset="4" />
      </svg>
      <svg className="dash" width="120" height="120" viewBox="0 0 120 120">
        <circle cx="60" cy="60" r="50" fill="none" stroke="#e2e8f0" stroke-width="10" />
        <circle cx="60" cy="60" r="50" fill="none" stroke="#16a34a" stroke-width="10" stroke-linecap="round" pathLength="100" stroke-dasharray="65 100" transform="rotate(-90 60 60)" />
      </svg>
      <div className="column"><div className="column"><svg className="dash" width="90" height="60" viewBox="0 0 90 60"><rect x="5" y="5" width="80" height="50" rx="12" fill="#fef3c7" stroke="#b45309" stroke-width="2" stroke-dasharray="6 3 2 3" /></svg></div></div>
      <div className="back"><i>1</i><i className="end">2</i><i>3</i></div>
    </div>
  );
}
export default function App(): UINode {
  return (
    <div id="root">
      <div id="nav"><div id="nav-lines" onClick={() => page.set("lines")} /><div id="nav-type" onClick={() => page.set("type")} /><div id="nav-layers" onClick={() => page.set("layers")} /><div id="nav-glows" onClick={() => page.set("glows")} /><div id="nav-cuts" onClick={() => page.set("cuts")} /><div id="nav-dashes" onClick={() => page.set("dashes")} /></div>
      {page.get() === "lines" ? <Lines /> : page.get() === "type" ? <Type /> : page.get() === "layers" ? <Layers /> : page.get() === "glows" ? <Glows /> : page.get() === "cuts" ? <Cuts /> : page.get() === "dashes" ? <Dashes /> : <Looks />}
    </div>
  );
}
