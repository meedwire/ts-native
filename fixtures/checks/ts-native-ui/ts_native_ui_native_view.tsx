import { console } from "native:console";
import { onChangedWatchers, signal } from "@meedwire/ts-native-ui";
import { Fragment, jsx, jsxs } from "@meedwire/ts-native-ui/jsx-runtime";
import { nativeView } from "@meedwire/ts-native-ui/native";
import { settleNatives, type NativeLayer } from "@meedwire/ts-native-ui-engine/box-tree/natives";
import { QUAD } from "@meedwire/ts-native-ui-engine/box-tree/paint";
import { reserveRegion } from "@meedwire/ts-native-ui-engine/box-tree/memory";
import { Screen } from "@meedwire/ts-native-ui-engine/box-tree/screen";
import { parse } from "@meedwire/ts-native-ui-css";

// Um componente do sistema dentro da página, sem janela: quem ele é, onde a página o põe e o que a página tem por cima dele.
let made = 0;
// Como os objetos de `apple:` e `android:`: o endereço é um getter da classe.
class View {
  held: number;
  press: () => void;
  constructor(press: () => void) { made += 1; this.held = made; this.press = press; }
  get nativeReference(): number { return this.held; }
  nativeRelease(): void { console.log("release " + this.held); this.held = 0; }
}
const views: View[] = [];
const Dial = nativeView({
  create: (props: { label: string; onPress: (label: string) => void }, now) => {
    console.log("create " + props.label);
    const view = new View(() => { now().onPress(now().label); });
    views.push(view);
    return view;
  },
  update: (view, props) => { console.log("update " + view.held + " " + props.label); },
  destroy: (view) => { console.log("destroy " + view.held); },
});
const layer: NativeLayer = {
  add: (view) => { console.log("add " + view); },
  place: (view, left, top, width, height) => { console.log("place " + view + " " + left + "," + top + "," + width + "," + height); },
  hide: (view) => { console.log("hide " + view); },
  remove: (view) => { console.log("remove " + view); },
  ask: () => { console.log("ask"); },
};
onChangedWatchers(() => layer.ask());
const label = signal("a"), menu = signal(false), shown = signal(true);

function App() {
  return (
    <div id="list">
      <div className="gap" />
      {shown.get() ? <Dial className="dial" label={label.get()} onPress={(now) => { label.set(now + "!"); }} /> : null}
      {menu.get() ? <div className="menu" /> : null}
      <div className="end" />
    </div>
  );
}

const quads = reserveRegion(1000 * QUAD);
const css = "#list{height:200px;overflow-y:scroll} .gap{height:50px} .dial{margin-left:10px;width:100px;height:60px} .end{height:900px}"
  + " .menu{position:absolute;left:20px;top:60px;width:30px;height:30px;background:#f00}";
const screen = new Screen(<App />, parse(css), 200, 300, 1);
let clock = 1000;
function frame(step: string): void {
  console.log("-- " + step);
  clock += 16;
  screen.frame(clock);
  screen.paint(quads, 1000);
  settleNatives(screen.tree, layer, 0, 0);
}
function touches(x: number, y: number): string { return screen.nativeAt(x, y) ? "component" : "page"; }

frame("first");
label.set("b");
frame("new props");
menu.set(true);
frame("menu over it");
console.log("30,70 " + touches(30, 70));
console.log("80,70 " + touches(80, 70));
menu.set(false);
frame("menu closed");
console.log("30,70 " + touches(30, 70));
screen.wheel(50, 50, 0, 30);
frame("scrolled");
screen.wheel(50, 50, 0, 500);
frame("out of view");
screen.wheel(50, 50, 0, -530);
frame("back");
views[0]?.press();
views[0]?.press();
frame("pressed");
shown.set(false);
frame("gone");
console.log("TS_NATIVE_UI_NATIVE_VIEW_DONE");
