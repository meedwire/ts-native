import { push, signal, type UINode } from "@meedwire/ts-native-ui";

// TOQUE EM TUDO QUE NAO ESTA PARADO NO LUGAR: movido por transform, coberto, cortado, rolado, preso no topo. Cada alvo diz quantas vezes
// foi tocado, e o ultimo tocado aparece em cima.
const TARGETS = ["moved", "scaled", "turned", "nested", "under", "over", "clipped", "round", "chip-1", "chip-2", "chip-3", "chip-4", "chip-5", "chip-6", "ghost", "pulled", "sticky", "row-1", "row-2", "row-3", "row-4", "corner", "spun"];
const taps = signal<number[]>(TARGETS.map(() => 0));
const last = signal<string>("ninguem");

export function resetTouchLab(): void {
  taps.set(TARGETS.map(() => 0));
  last.set("ninguem");
}
function touch(name: string): void {
  taps.update((all) => all.map((n, i) => TARGETS[i] === name ? n + 1 : n));
  last.set(name);
}

function Target(props: { name: string; className: string }): UINode {
  const n = taps.get()[TARGETS.indexOf(props.name)] ?? 0;
  return (
    <div id={"touch-" + props.name} className={"touch-target " + props.className + (n % 2 === 1 ? " touch-on" : "")} onClick={() => touch(props.name)}>
      {props.name + " " + n}
    </div>
  );
}

export default function TouchLabPage(): UINode {
  return (
    <section id="scene-touch-lab" className="scene-panel">
      <div className="back-button" onClick={() => push("/")}>Back</div>
      <h2 className="scene-title">Touch Lab</h2>
      <div id="touch-last" className="lab-note">{"Ultimo: " + last.get()}</div>
      <div className="touch-stage">
        <Target name="moved" className="touch-moved" />
        <Target name="scaled" className="touch-scaled" />
        <Target name="turned" className="touch-turned" />
        <div className="touch-outer"><div className="touch-inner"><Target name="nested" className="touch-small" /></div></div>
      </div>
      <div className="touch-stage touch-low">
        <Target name="under" className="touch-under" />
        <Target name="over" className="touch-over" />
        <div className="touch-glass"></div>
        <Target name="ghost" className="touch-ghost" />
      </div>
      <div className="touch-row">
        <div className="touch-window"><Target name="clipped" className="touch-long" /></div>
        <div className="touch-window touch-circle"><Target name="round" className="touch-long" /></div>
        <div className="touch-window touch-spin"><Target name="spun" className="touch-long" /></div>
      </div>
      <div className="touch-strip">
        <Target name="chip-1" className="touch-chip" />
        <Target name="chip-2" className="touch-chip" />
        <Target name="chip-3" className="touch-chip" />
        <Target name="chip-4" className="touch-chip" />
        <Target name="chip-5" className="touch-chip" />
        <Target name="chip-6" className="touch-chip" />
      </div>
      <div className="touch-scroller">
        <Target name="sticky" className="touch-sticky" />
        <Target name="row-1" className="touch-line" />
        <Target name="row-2" className="touch-line" />
        <Target name="pulled" className="touch-pulled" />
        <Target name="row-3" className="touch-line" />
        <Target name="row-4" className="touch-line" />
        <Target name="corner" className="touch-corner" />
      </div>
    </section>
  );
}
