import { push, signal, type UINode } from "@meedwire/ts-native-ui";

// `filter` e `backdrop-filter`: uma imagem que troca de filtro com transicao, o desfoque gaussiano em varias forcas, e um vidro sobre uma lista
// que rola por baixo dele.
const EFFECTS: [string, string][] = [
  ["none", "Nenhum"], ["blur", "Desfoque"], ["gray", "Cinza"], ["sepia", "Sepia"], ["hue", "Matiz"], ["vivid", "Vivo"], ["dark", "Escuro"], ["shadow", "Sombra"], ["all", "Tudo"],
];
const STRENGTHS = [0, 4, 10, 24];
const ROWS = Array.from({ length: 24 }, (_, i) => i);
const effect = signal<string>("none");
const strength = signal<number>(10);

export function resetFilterLab(): void {
  effect.set("none");
  strength.set(10);
}
function Scene(props: { className: string }): UINode {
  return (
    <div className={"filter-scene " + props.className}>
      <div className="filter-sun"></div>
      <div className="filter-hill filter-far"></div>
      <div className="filter-hill filter-near"></div>
      <div className="filter-word">ts-native</div>
    </div>
  );
}

export default function FilterLabPage(): UINode {
  return (
    <section id="scene-filter-lab" className="scene-panel">
      <div className="lab-bar">
        <h2 className="scene-title lab-bar-title">Filter Lab</h2>
        <button className="lab-button" onClick={() => push("/")}>Back</button>
      </div>
      <div className="lab-note">O filtro muda com transição de 300 ms.</div>
      <Scene className={"filter-" + effect.get()} />
      <div className="lab-buttons">
        {EFFECTS.map(([name, text]) => <button key={name} id={"filter-" + name} className={effect.get() === name ? "lab-button lab-picked" : "lab-button"} onClick={() => effect.set(name)}>{text}</button>)}
      </div>
      <div className="lab-note">Vidro: role a lista por baixo dele.</div>
      <div className="lab-buttons">
        {STRENGTHS.map((px) => <button key={px} id={"glass-" + px} className={strength.get() === px ? "lab-button lab-picked" : "lab-button"} onClick={() => strength.set(px)}>{px + " px"}</button>)}
      </div>
      <div className="glass-stage">
        <div id="glass-list" className="glass-list">{ROWS.map((i) => <div key={i} className={"glass-row glass-row-" + i % 6}>{"Pedido " + (i + 1)}</div>)}</div>
        <div className={"glass glass-" + strength.get()}>
          <b>Vidro fosco</b>
          <span>{"blur(" + strength.get() + "px)"}</span>
        </div>
      </div>
    </section>
  );
}
