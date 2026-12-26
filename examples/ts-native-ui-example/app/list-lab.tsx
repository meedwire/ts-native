import { computed, push, signal, type UINode } from "@meedwire/ts-native-ui";

// LISTA QUE MUDA DE TODO JEITO: entra no comeco, no meio e no fim, sai, troca de lugar, muda de estado, filtra, esvazia.
interface Task { id: number; name: string; done: boolean; level: number }
const LEVELS = ["baixa", "media", "alta"];
const START: Task[] = [
  { id: 1, name: "Comprar pao", done: false, level: 0 },
  { id: 2, name: "Ligar para o cliente que reclamou da entrega de ontem a noite", done: true, level: 2 },
  { id: 3, name: "Fechar o caixa", done: false, level: 1 },
  { id: 4, name: "Trocar o oleo", done: false, level: 0 },
];
const tasks = signal<Task[]>(START);
const filter = signal<string>("todas");
const chosen = signal<number>(0);
let next = 5;

export function resetListLab(): void {
  tasks.set(START);
  filter.set("todas");
  chosen.set(0);
  next = 5;
}
function make(): Task {
  const id = next++;
  return { id, name: id % 3 === 0 ? "Tarefa " + id + " com um nome bem comprido, que passa de uma linha e empurra as outras" : "Tarefa " + id, done: false, level: id % 3 };
}
function insert(at: number): void {
  const row = make();
  tasks.update((all) => [...all.slice(0, at), row, ...all.slice(at)]);
}
function change(id: number, how: (task: Task) => Task): void { tasks.update((all) => all.map((task) => task.id === id ? how(task) : task)); }
function up(id: number): void {
  tasks.update((all) => {
    const at = all.findIndex((task) => task.id === id), row = all[at], above = all[at - 1];
    return row === undefined || above === undefined ? all : [...all.slice(0, at - 1), row, above, ...all.slice(at + 1)];
  });
}

const seen = computed(() => tasks.get().filter((task) => filter.get() === "todas" || task.done === (filter.get() === "feitas")));

function Row(props: { task: Task }): UINode {
  const { id, name, done, level } = props.task;
  return (
    <div id={"task-" + id} className={"task" + (done ? " task-done" : "") + (chosen.get() === id ? " task-chosen" : "")} onClick={() => chosen.set(id)}>
      <button className="lab-button" onClick={() => change(id, (task) => ({ ...task, done: !task.done }))}>{done ? "v" : "o"}</button>
      <span className="task-name">{name}</span>
      <span className={"badge badge-" + level} onClick={() => change(id, (task) => ({ ...task, level: (task.level + 1) % 3 }))}>{LEVELS[level]}</span>
      <button className="lab-button" onClick={() => up(id)}>^</button>
      <button className="lab-button lab-danger" onClick={() => tasks.update((all) => all.filter((task) => task.id !== id))}>x</button>
    </div>
  );
}
function Filter(props: { name: string }): UINode {
  return <button className={filter.get() === props.name ? "lab-button lab-picked" : "lab-button"} onClick={() => filter.set(props.name)}>{props.name}</button>;
}

export default function ListLabPage(): UINode {
  const rows = seen.get(), left = tasks.get().filter((task) => !task.done).length;
  return (
    <section id="scene-list-lab" className="scene-panel">
      <div className="lab-bar">
        <h2 className="scene-title lab-bar-title">List Lab</h2>
        <button className="lab-button" onClick={() => push("/")}>Back</button>
      </div>
      <div className="lab-buttons">
        <button className="lab-button" onClick={() => insert(0)}>Comeco</button>
        <button className="lab-button" onClick={() => insert(Math.floor(tasks.get().length / 2))}>Meio</button>
        <button className="lab-button" onClick={() => insert(tasks.get().length)}>Fim</button>
        <button className="lab-button" onClick={() => tasks.update((all) => all.slice().reverse())}>Inverter</button>
        <button className="lab-button" onClick={() => tasks.update((all) => all.filter((task) => !task.done))}>Limpar feitas</button>
        <button className="lab-button lab-danger" onClick={() => tasks.set([])}>Esvaziar</button>
      </div>
      <div className="lab-buttons">
        <Filter name="todas" />
        <Filter name="abertas" />
        <Filter name="feitas" />
      </div>
      <div className="task-list">
        {rows.length === 0 ? <div className="lab-empty">Nada por aqui</div> : rows.map((task) => <Row key={task.id} task={task} />)}
      </div>
      <div id="list-left" className="lab-note">{left === 1 ? "Falta 1" : "Faltam " + left}</div>
    </section>
  );
}
