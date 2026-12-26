import { performance } from "native:performance";
import { push, signal, type UINode } from "@meedwire/ts-native-ui";
import { countPrimes, LAST } from "../../threads/primes";

// CONTA PESADA FORA DA TELA: os primos ate 4 milhoes em 1 a 8 threads (`native:threads`). O circulo gira na thread da tela e nao para.
const CHOICES = [1, 2, 4, 8];
const running = signal<number>(0);
const found = signal<number>(0);
const times = signal<number[]>(CHOICES.map(() => 0));
let stop = new AbortController();

export function resetThreadsLab(): void {
  stop.abort();
  running.set(0);
  found.set(0);
  times.set(CHOICES.map(() => 0));
}
async function count(threads: number): Promise<void> {
  if (running.get() !== 0) return;
  const own = new AbortController(), began = performance.now();
  stop = own;
  running.set(threads);
  try {
    const primes = await countPrimes(threads, own.signal);
    found.set(primes);
    times.update((all) => all.map((time, at) => CHOICES[at] === threads ? Math.round(performance.now() - began) : time));
  } catch {
    found.set(0);
  }
  running.set(0);
}
function said(): string {
  if (running.get() !== 0) return `Contando em ${running.get()}...`;
  return found.get() === 0 ? "Escolha quantas threads usar" : `${found.get()} primos`;
}
function Choice(props: { at: number; threads: number }): UINode {
  const time = times.get()[props.at] ?? 0, one = times.get()[0] ?? 0;
  return (
    <button id={"threads-" + props.threads} className={running.get() === props.threads ? "threads-choice threads-on" : "threads-choice"} onClick={() => { void count(props.threads); }}>
      <div className="threads-many">{props.threads === 1 ? "1 thread" : `${props.threads} threads`}</div>
      <div className="threads-time">{time === 0 ? "medir" : `${time} ms`}</div>
      <div className="threads-gain">{time === 0 || one === 0 || props.threads === 1 ? "" : `${(one / time).toFixed(1)}x mais rápido`}</div>
    </button>
  );
}

export default function ThreadsLabPage(): UINode {
  return (
    <section id="scene-threads-lab" className="scene-panel">
      <div className="lab-bar">
        <h2 className="scene-title lab-bar-title">Threads Lab</h2>
        <button className="lab-button" onClick={() => push("/")}>Back</button>
      </div>
      <div className="lab-line">
        <div className="lab-text">Primos até {LAST / 1000000} milhões</div>
        <div className="threads-spinner"></div>
      </div>
      <div className="threads-choices">{CHOICES.map((threads, at) => <Choice key={threads} at={at} threads={threads} />)}</div>
      <div className="lab-line">
        <div id="threads-found" className="lab-text">{said()}</div>
        <button id="threads-cancel" className="lab-button" disabled={running.get() === 0} onClick={() => stop.abort()}>Cancelar</button>
      </div>
    </section>
  );
}
