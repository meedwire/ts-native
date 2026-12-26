import { computed, push, signal, type UICheckedEvent, type UINode } from "@meedwire/ts-native-ui";

// ESTADOS QUE MUDAM O DESENHO: tema herdado, tamanho da letra, ordem e forma da caixa, regras por lugar, regras de um irmao, abas que guardam
// o que tinham, conta que cresce.
const TABS = ["Resumo", "Itens", "Historico"];
const dark = signal<boolean>(true);
const large = signal<boolean>(false);
const shape = signal<number>(0);
const tab = signal<string>("Resumo");
const total = signal<number>(7);
const cells = signal<number>(3);
const flagged = signal<number>(-1);
const agreed = signal<boolean>(false);
const SHAPES = ["shape-row", "shape-column", "shape-block", "shape-none", "shape-inline"];

export function resetStateLab(): void {
  dark.set(true);
  large.set(false);
  shape.set(0);
  tab.set("Resumo");
  total.set(7);
  cells.set(3);
  flagged.set(-1);
  agreed.set(false);
}
const theme = computed(() => (dark.get() ? "theme theme-dark" : "theme theme-light") + (large.get() ? " theme-large" : ""));

function Counter(props: { name: string }): UINode {
  return (
    <div className="counter">
      <button className="lab-button" onClick={() => total.update((n) => Math.max(0, n - 1))}>-</button>
      <span className="theme-text">{props.name + " "}<b>{total.get()}</b>{total.get() > 9 ? " itens no carrinho, ja passou de nove" : " itens"}</span>
      <button className="lab-button" onClick={() => total.update((n) => n * 2 + 1)}>+</button>
    </div>
  );
}
function Cells(): UINode {
  const out: UINode[] = [];
  for (let i = 0; i < cells.get(); i++) out.push(<div key={i} className={flagged.get() === i ? "cell cell-flag" : "cell"} onClick={() => flagged.set(flagged.get() === i ? -1 : i)}>{i + 1}</div>);
  return <div className="cells">{out}</div>;
}
function Tab(props: { name: string }): UINode {
  return <div id={"tab-" + props.name} className={tab.get() === props.name ? "tab tab-on" : "tab"} onClick={() => tab.set(props.name)}>{props.name}</div>;
}
function Panel(): UINode {
  if (tab.get() === "Itens") return <ul className="panel-list">{[1, 2, 3].map((n) => <li key={n}>{"Item " + n + " de " + total.get()}</li>)}</ul>;
  if (tab.get() === "Historico") return <><p className="theme-text">Ontem foi um dia comum, com poucas vendas.</p><p className="theme-text">Hoje <i>esta</i> melhor.</p></>;
  return <Counter name="Resumo:" />;
}

export default function StateLabPage(): UINode {
  return (
    <section id="scene-state-lab" className="scene-panel">
      <div className="lab-bar">
        <h2 className="scene-title lab-bar-title">State Lab</h2>
        <button className="lab-button" onClick={() => push("/")}>Back</button>
      </div>
      <div className="lab-buttons">
        <button className="lab-button" onClick={() => dark.set(!dark.get())}>Tema</button>
        <button className="lab-button" onClick={() => large.set(!large.get())}>Letra</button>
        <button className="lab-button" onClick={() => shape.set((shape.get() + 1) % SHAPES.length)}>Forma</button>
        <button className="lab-button" onClick={() => cells.update((n) => n + 1)}>Mais uma</button>
        <button className="lab-button" onClick={() => cells.update((n) => Math.max(0, n - 1))}>Menos uma</button>
      </div>
      <div className={theme}>
        <Counter name="Sacola:" />
        <div className={computed(() => "shape " + SHAPES[shape.get()])}>
          <div className="shape-item">um</div>
          <div className="shape-item shape-wide">dois com mais texto</div>
          <div className="shape-item">tres</div>
        </div>
        <Cells />
        <div className="tabs">{TABS.map((name) => <Tab key={name} name={name} />)}</div>
        <div className="panel"><Panel /></div>
        <label className="peer">
          <input id="peer-box" type="checkbox" className="peer-box" />
          <span className="peer-text">O texto muda com a caixa ao lado</span>
        </label>
        <label className="peer">
          <input id="agree-box" type="checkbox" className="peer-box" checked={agreed} onChange={(event: UICheckedEvent) => agreed.set(event.target.checked)} />
          <span className="peer-text">O mesmo, com o valor guardado pelo app</span>
        </label>
        <div className="press-card" onClick={() => total.set(1)}>
          <div className="press-title">Segure aqui</div>
          <div className="press-text">O que esta dentro muda junto</div>
        </div>
      </div>
    </section>
  );
}
