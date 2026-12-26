import { signal, type UINode } from "@meedwire/ts-native-ui";
import "./app.css";
// `filter` e `backdrop-filter` de todas as formas. Comparado ao Chrome por `bun run test:ui-chrome css-filters`.
const colors = ["none", "bright", "dim", "contrast", "flat", "gray", "half-gray", "hue", "hue-back", "invert", "half-invert", "faint", "saturate", "dull", "sepia", "half-sepia"];
const lists = ["order-a", "order-b", "cut-a", "cut-b", "five", "vars", "calc", "again", "webkit", "wrong", "blur-hue", "hue-blur"];
const blurs = ["b1", "b2", "b5", "b12", "b30", "b0"];
const drops = ["plain", "soft", "colored", "ink", "twice", "after-hue", "wide", "blurred"];
const names = ["colors", "lists", "blur", "drops", "behind", "holds", "nested", "moves"];
const moves = ["to-blur", "to-gray", "longer", "from-none", "to-drop", "to-back"];
const page = signal("colors");
function Card(props: { name: string }): UINode {
  return <div className={"card " + props.name}><i className="dot" /><b>Ab</b><span className="glass" /></div>;
}
function Colors(): UINode {
  return (
    <div id="colors">
      <div className="row">{colors.map((name) => <div key={name} className={"flat " + name} />)}</div>
      <div className="row">{colors.map((name) => <Card key={name} name={name} />)}</div>
      <div className="row">{colors.map((name) => <div key={name} className={"flat ramp " + name} />)}</div>
    </div>
  );
}
function Lists(): UINode {
  return (
    <div id="lists">
      <div className="row">{lists.map((name) => <div key={name} className={"flat " + name} />)}</div>
      <div className="row">{lists.map((name) => <Card key={name} name={name} />)}</div>
    </div>
  );
}
function Blur(): UINode {
  return (
    <div id="blur">
      <div className="row wide">{blurs.map((name) => <Card key={name} name={name} />)}</div>
      <div className="row"><div className="window"><div className="flat b12" /></div><div className="window round"><div className="flat b12" /></div><div className="inside b5"><div className="flat" /></div></div>
      <p className="words b2">Blurred words, out of the focus</p>
      <div className="huge" />
    </div>
  );
}
function Drops(): UINode {
  return (
    <div id="drops">
      <div className="row wide">{drops.map((name) => <div key={name} className={"ring drop-" + name}><b>Ab</b></div>)}</div>
      <p className="words drop-ink">The shadow of the words</p>
      <div className="row"><div className="window"><div className="flat drop-wide" /></div></div>
    </div>
  );
}
function Behind(): UINode {
  return (
    <div id="behind">
      <div className="stripes">{["a", "b", "c", "d", "e", "f", "g", "h"].map((name) => <i key={name} className={"stripe s-" + name} />)}</div>
      <div className="over at-1 back-blur">Glass</div>
      <div className="over at-2 back-blur round">Round</div>
      <div className="over at-3 back-gray" />
      <div className="over at-4 back-many round" />
      <div className="over at-5 back-blur half">Half</div>
      <div className="over at-6"><div className="back-blur fill">Cut</div></div>
      <div className="over at-7 back-huge" />
      <div className="over at-8 back-invert framed" />
    </div>
  );
}
function Holds(): UINode {
  return (
    <div id="holds">
      <div className="holder gray"><div className="fixed">Fixed</div><div className="absolute" /></div>
      <div className="holder back"><div className="fixed">Fixed</div><div className="absolute" /></div>
      <div className="stack"><div className="lower gray"><div className="top" /></div><div className="cover" /></div>
    </div>
  );
}
function Nested(): UINode {
  return (
    <div id="nested">
      <div className="stripes">{["a", "b", "c", "d", "e", "f", "g", "h"].map((name) => <i key={name} className={"stripe s-" + name} />)}</div>
      <div className="hold at-1 fade"><div className="flat b5" /></div>
      <div className="hold at-2 half-gray"><div className="flat b5" /><div className="flat half" /></div>
      <div className="hold at-3 b2"><div className="flat drop-soft" /></div>
      <div className="hold at-4 turned"><div className="flat b5" /></div>
      <div className="hold at-5 turned gray"><b>Turn</b></div>
      <div className="hold at-6 fade"><div className="back-blur fill">Root</div></div>
      <div className="hold at-7 back-blur"><div className="back-gray inner">In</div></div>
      <div className="hold at-8 back-blur drop-soft">Both</div>
    </div>
  );
}
function Moves(): UINode {
  return (
    <div id="moves">
      {["early", "late"].map((when) => <div key={when} className={"row wide " + when}>{moves.map((name) => <div key={name} className={"flat move " + name}><i className="dot" /></div>)}</div>)}
    </div>
  );
}
export default function App(): UINode {
  const now = page.get();
  return (
    <div id="root">
      <div id="nav">{names.map((name) => <div key={name} id={"nav-" + name} onClick={() => page.set(name)} />)}</div>
      {now === "lists" ? <Lists /> : now === "blur" ? <Blur /> : now === "drops" ? <Drops /> : now === "behind" ? <Behind /> : now === "holds" ? <Holds /> : now === "nested" ? <Nested /> : now === "moves" ? <Moves /> : <Colors />}
    </div>
  );
}
