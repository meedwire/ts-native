// The primes below 4 million, counted in 1 to 8 threads while the page goes on moving.
import { performance } from "native:performance";
import { signal, type UINode } from "@meedwire/ts-native-ui";
import { countPrimes, LAST } from "./primes.ts";
import "./app.css";

const CHOICES = [1, 2, 4, 8];
const running = signal(0), found = signal(0), times = signal<number[]>([0, 0, 0, 0]);
let cancel = new AbortController();

async function run(threads: number): Promise<void> {
  if (running.get() !== 0) return;
  cancel = new AbortController();
  running.set(threads);
  const began = performance.now();
  try {
    found.set(await countPrimes(threads, cancel.signal));
    times.set(times.get().map((time, at) => CHOICES[at] === threads ? Math.round(performance.now() - began) : time));
  } catch {
    found.set(0);
  }
  running.set(0);
}

function Choice(props: { at: number; threads: number }): UINode {
  const time = times.get()[props.at] ?? 0, one = times.get()[0] ?? 0;
  return (
    <button id={"run-" + props.threads} className={running.get() === props.threads ? "choice choice-on" : "choice"} onClick={() => { void run(props.threads); }}>
      <div className="many">{props.threads === 1 ? "1 thread" : `${props.threads} threads`}</div>
      <div className="time">{time === 0 ? "medir" : `${time} ms`}</div>
      <div className="gain">{time === 0 || one === 0 || props.threads === 1 ? "" : `${(one / time).toFixed(1)}x mais rápido`}</div>
    </button>
  );
}
export default function App(): UINode {
  return (
    <div className="page">
      <div className="top">
        <div>
          <div className="title">Threads em TypeScript</div>
          <div className="note">Primos até {LAST / 1000000} milhões</div>
        </div>
        <div className="spinner"></div>
      </div>
      <div className="choices">{CHOICES.map((threads, at) => <Choice key={threads} at={at} threads={threads} />)}</div>
      <div className="panel">
        <div id="found" className="found">{running.get() !== 0 ? "Contando..." : found.get() === 0 ? "Escolha quantas threads usar" : `${found.get()} primos encontrados`}</div>
        <button id="cancel" className={running.get() === 0 ? "cancel cancel-off" : "cancel"} onClick={() => cancel.abort()}>Cancelar</button>
      </div>
      <div className="note">O círculo gira na thread da tela: ele não para enquanto as outras contam.</div>
    </div>
  );
}
