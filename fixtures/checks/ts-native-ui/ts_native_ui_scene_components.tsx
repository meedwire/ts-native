// Componentes: props (com opcionais ausentes), filhos, aninhamento, signal lido no corpo, filho condicional e o espaco do texto JSX.
import { console } from "native:console";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { describeScene } from "@meedwire/ts-native-ui-test/scene-api";

interface LabelProps { id: string; text: string; tone: string; active?: boolean; extra?: number }

const runs = signal(0);
const open = signal(false);
let bodies = 0, directs = 0;

function Label(props: LabelProps): UINode {
  const flag = props.active === true ? "on" : "off", extra = props.extra === undefined ? "-" : "" + props.extra;
  return <div id={props.id} className={props.tone}>{props.text + "|" + flag + "|" + extra}</div>;
}
function Card(props: { id: string; children: UINode }): UINode { return <div id={props.id} className="card">{props.children}</div>; }
function Counter(): UINode {
  bodies += 1;
  const count = runs.get();
  return <div id="counter">{"runs " + count}</div>;
}
// Lido dentro do JSX, o signal so troca o texto: o corpo nao roda de novo.
function Direct(): UINode {
  directs += 1;
  return <div id="direct">{"direct " + runs.get()}</div>;
}
function Spaces(): UINode {
  const route = "Overflow & Scroll";
  return (
    <>
      <div id="inline">Selected: {route} / taps: 0</div>
      <div id="lines">
        content row alpha
        content row beta
      </div>
    </>
  );
}
function Details(): UINode { return <div id="details">{open.get() ? <span id="inside">inside</span> : "closed"}</div>; }

describeScene("Components", scene => {
  scene.env({ viewport: { width: 400, height: 400, density: 1 } });
  scene.css(`div { font-size: 16px; line-height: 20px; } .strong { color: #ff0000; } .card { padding: 4px; }`);
  scene.root(() => (
    <div id="root">
      <Label id="a" text="t1" tone="strong" />
      <Label id="b" text="t2" tone="plain" active={true} />
      <Label id="c" text="t3" tone="plain" extra={42} />
      <Card id="outer"><Card id="inner"><Label id="d" text="t4" tone="plain" active={true} extra={7} /></Card></Card>
      <Counter />
      <Direct />
      <Spaces />
      <Details />
    </div>
  ));
  scene.expectText("#a").toHaveLines([{ text: "t1|off|-", y: 0 }]);
  scene.expectComputedStyle("#a").toMatch({ color: "#ff0000" });
  scene.expectText("#b").toHaveLines([{ text: "t2|on|-", y: 20 }]);
  scene.expectText("#c").toHaveLines([{ text: "t3|off|42", y: 40 }]);
  scene.expectLayout("#outer").toMatchBox({ x: 0, y: 60, width: 400, height: 36 });
  scene.expectLayout("#inner").toMatchBox({ x: 4, y: 64, width: 392, height: 28 });
  scene.expectText("#d").toHaveLines([{ text: "t4|on|7", x: 8, y: 68 }]);
  scene.expectText("#inline").toHaveLines([{ text: "Selected: Overflow & Scroll / taps: 0", runs: [{ text: "Selected:" }, { text: "Overflow & Scroll" }, { text: "/ taps: 0" }] }]);
  scene.expectText("#lines").toHaveLines([{ text: "content row alpha content row beta" }]);
  scene.expectText("#details").toHaveLines([{ text: "closed" }]);

  scene.action("a signal read in the body runs that body again, and no other", action => {
    const before = bodies;
    if (before !== 1) throw new Error("the body ran " + before + " times before anything changed");
    runs.set(1);
    action.expectText("#counter").toHaveLines([{ text: "runs 1" }]);
    if (bodies !== 2) throw new Error("the body ran " + bodies + " times");
    action.expectText("#direct").toHaveLines([{ text: "direct 1" }]);
    if (directs !== 1) throw new Error("a text that changed ran the body around it");
  });
  scene.action("a conditional child comes and goes", action => {
    open.set(true);
    action.expectText("#inside").toHaveLines([{ text: "inside" }]);
    open.set(false);
    action.expectText("#details").toHaveLines([{ text: "closed" }]);
  });
});

console.log("TS_NATIVE_UI_SCENE_COMPONENTS_DONE");
