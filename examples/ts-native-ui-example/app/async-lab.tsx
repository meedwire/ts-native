import { performance } from "native:performance";
import { setTimeout } from "native:timers";
import { push, signal, type UINode } from "@meedwire/ts-native-ui";

// `async`/`await` NOS EVENTOS DA TELA: um depois do outro, todos juntos, uma falha pega com `catch`, e o que ja esta pronto (que tem de aparecer
// sem esperar timer nenhum).
const log = signal<string[]>([]);
const busy = signal<boolean>(false);
let turn = 0;

export function resetAsyncLab(): void {
  turn += 1;
  log.set([]);
  busy.set(false);
}
function pause(ms: number): Promise<void> {
  return new Promise<void>((done) => { setTimeout(() => done(), ms); });
}
async function order(name: string, ms: number): Promise<string> {
  await pause(ms);
  if (name === "Suco") throw new Error("acabou o suco");
  return name;
}
// Runs what a button asks for. What was asked for before the page was cleaned says nothing any more.
async function run(title: string, work: (say: (text: string) => void) => Promise<void>): Promise<void> {
  if (busy.get()) return;
  turn += 1;
  const mine = turn, began = performance.now(), say = (text: string): void => { if (mine === turn) log.update((all) => [...all, text]); };
  busy.set(true);
  log.set([title]);
  try { await work(say); } catch (error) { say("Falhou: " + (error instanceof Error ? error.message : "sem motivo")); }
  say(`Fim em ${Math.round((performance.now() - began) / 100) / 10} s`);
  if (mine === turn) busy.set(false);
}
async function oneByOne(say: (text: string) => void): Promise<void> {
  for (const name of ["Pizza", "Salada", "Café"]) say("Pronto: " + await order(name, 400));
}
async function together(say: (text: string) => void): Promise<void> {
  const ready = await Promise.all([order("Pizza", 400), order("Salada", 400), order("Café", 400)]);
  say("Prontos: " + ready.join(", "));
}
async function failing(say: (text: string) => void): Promise<void> {
  say("Pronto: " + await order("Pizza", 200));
  say("Pronto: " + await order("Suco", 200));
}
async function atOnce(say: (text: string) => void): Promise<void> {
  for (let i = 1; i <= 3; i++) say("Passo " + await Promise.resolve(i));
}
function Run(props: { id: string; title: string; work: (say: (text: string) => void) => Promise<void> }): UINode {
  return <button id={props.id} className="lab-button" disabled={busy.get()} onClick={() => { void run(props.title, props.work); }}>{props.title}</button>;
}

export default function AsyncLabPage(): UINode {
  return (
    <section id="scene-async-lab" className="scene-panel">
      <div className="lab-bar">
        <h2 className="scene-title lab-bar-title">Async Lab</h2>
        <button className="lab-button" onClick={() => push("/")}>Back</button>
      </div>
      <div className="lab-buttons">
        <Run id="async-one" title="Um por vez" work={oneByOne} />
        <Run id="async-all" title="Todos juntos" work={together} />
        <Run id="async-fail" title="Com falha" work={failing} />
        <Run id="async-now" title="Sem espera" work={atOnce} />
      </div>
      <div id="async-log" className="async-log">
        {log.get().length === 0 ? <div className="lab-empty">Escolha um pedido</div> : log.get().map((text, i) => <div key={i} className={i === 0 ? "async-line async-title" : "async-line"}>{text}</div>)}
      </div>
    </section>
  );
}
