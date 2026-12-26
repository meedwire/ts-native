import { push, signal, type UINode } from "@meedwire/ts-native-ui";

// O QUE APARECE POR CIMA: gaveta que entra por transform, secoes que abrem e fecham, janela no meio da tela, aviso no pe.
const SECTIONS = ["Pedidos", "Cardapio", "Clientes"];
const open = signal<boolean>(false);
const sections = signal<string[]>(["Pedidos"]);
const chosen = signal<string>("nada");
const asking = signal<string>("");
const notices = signal<string[]>([]);

export function resetDrawerLab(): void {
  open.set(false);
  sections.set(["Pedidos"]);
  chosen.set("nada");
  asking.set("");
  notices.set([]);
}
function flip(name: string): void {
  sections.update((all) => all.includes(name) ? all.filter((other) => other !== name) : [...all, name]);
}
function choose(name: string): void {
  chosen.set(name);
  open.set(false);
}
function answer(yes: boolean): void {
  const name = asking.get();
  notices.update((all) => [...all, (yes ? "Apagado: " : "Mantido: ") + name].slice(-3));
  asking.set("");
}

function Section(props: { name: string }): UINode {
  const shown = sections.get().includes(props.name);
  return (
    <div className={shown ? "drawer-section drawer-shown" : "drawer-section"}>
      <div id={"section-" + props.name} className="drawer-head" onClick={() => flip(props.name)}>
        <span className="drawer-name">{props.name}</span>
        <span className="drawer-arrow">{shown ? "-" : "+"}</span>
      </div>
      <div className="drawer-items">
        <div className="drawer-item" onClick={() => choose(props.name + " / Lista")}>Lista</div>
        <div className="drawer-item" onClick={() => choose(props.name + " / Relatorio do mes inteiro")}>Relatorio do mes inteiro</div>
      </div>
    </div>
  );
}

function Drawer(): UINode {
  return (
    <>
      <div id="drawer-shade" className={open.get() ? "drawer-shade drawer-shade-on" : "drawer-shade"} onClick={() => open.set(false)}></div>
      <div id="drawer" className={open.get() ? "drawer drawer-open" : "drawer"}>
        <div className="drawer-top">
          <span className="drawer-name">Menu</span>
          <button id="drawer-close" className="lab-button" onClick={() => open.set(false)}>X</button>
        </div>
        {SECTIONS.map((name) => <Section key={name} name={name} />)}
      </div>
    </>
  );
}

function Question(): UINode {
  if (asking.get() === "") return <></>;
  return (
    <div id="question" className="dialog-shade" onClick={() => asking.set("")}>
      <div className="dialog" onClick={() => {}}>
        <div className="dialog-title">{"Apagar " + asking.get() + "?"}</div>
        <div className="dialog-text">Isso nao pode ser desfeito, e o texto e longo o bastante para quebrar em mais de uma linha.</div>
        <div className="dialog-actions">
          <button id="question-no" className="lab-button" onClick={() => answer(false)}>Nao</button>
          <button id="question-yes" className="lab-button lab-danger" onClick={() => answer(true)}>Apagar</button>
        </div>
      </div>
    </div>
  );
}

export default function DrawerLabPage(): UINode {
  return (
    <section id="scene-drawer-lab" className="scene-panel">
      <div className="lab-bar">
        <button id="drawer-open" className="lab-button" onClick={() => open.set(true)}>Menu</button>
        <h2 className="scene-title lab-bar-title">Drawer Lab</h2>
        <button className="lab-button" onClick={() => push("/")}>Back</button>
      </div>
      <div id="drawer-chosen" className="lab-note">{"Escolhido: " + chosen.get()}</div>
      {["Mesa 1", "Mesa 2", "Mesa 3"].map((name) => (
        <div key={name} className="lab-line">
          <span className="lab-text">{name}</span>
          <button id={"delete-" + name} className="lab-button" onClick={() => asking.set(name)}>Apagar</button>
        </div>
      ))}
      <Drawer />
      <Question />
      <div className="notices">
        {notices.get().map((text, i) => <div key={i + text} className="notice" onClick={() => notices.update((all) => all.filter((_, at) => at !== i))}>{text}</div>)}
      </div>
    </section>
  );
}
