/**
 * How far a compilation is, for who waits for it (`documentation/reference/HOT_RELOAD.md`, "O andamento da compilação").
 *
 * The compiler says which step begins and how much of it is done; `Meter` turns that into a percentage, and `ProgressView` into one line of a
 * terminal. The percentage comes from how long each step took the last time (`progress-times.ts`): with no last time there is none.
 *
 * Nothing here loads the compiler: `ts-native dev` draws the line too, and it opens an app before the compiler is ready.
 */
import { writeSync } from "node:fs";

/** In the order in which they happen. */
const STEPS = ["read", "rules", "types", "runtime", "lower", "transform", "optimize", "plan", "emit", "assemble", "link"] as const;
export type Step = typeof STEPS[number];
const TITLES: Readonly<Record<Step, { readonly title: string; readonly unit?: string }>> = {
  read: { title: "lendo os arquivos" },
  rules: { title: "verificando as regras", unit: "arquivos" },
  types: { title: "verificando os tipos", unit: "arquivos" },
  runtime: { title: "preparando o runtime" },
  lower: { title: "traduzindo o programa", unit: "arquivos" },
  transform: { title: "transformando o programa" },
  optimize: { title: "otimizando" },
  plan: { title: "analisando as funções" },
  emit: { title: "gerando o código", unit: "funções" },
  assemble: { title: "montando" },
  link: { title: "ligando" },
};

/** What the compiler tells while it works. */
export type Count = (done: number, total: number) => void;
export interface Progress {
  readonly step: (step: Step) => void;
  /** Of the step that is going. */
  readonly count: Count;
}

/** How long each step took, in milliseconds. */
export type StepTimes = Readonly<Partial<Record<Step, number>>>;

export interface ProgressState {
  readonly step: Step;
  /** Left out when nothing tells how long the rest takes. */
  readonly percent?: number;
  readonly done?: number;
  readonly total?: number;
}

/** No one reads faster than this, and writing costs. */
const EVERY = 100;

export class Meter implements Progress {
  private at: Step | undefined;
  private since = 0;
  private told = 0;
  private percent = 0;
  private readonly took: Partial<Record<Step, number>> = {};
  private readonly whole: number;

  constructor(private readonly show: (state: ProgressState) => void, private readonly last: StepTimes | undefined, private readonly now: () => number = () => performance.now()) {
    this.whole = STEPS.reduce((sum, step) => sum + (last?.[step] ?? 0), 0);
  }

  readonly step = (step: Step): void => {
    this.close();
    this.at = step;
    this.tell(step, 0);
  };
  readonly count: Count = (done, total) => {
    if (this.at === undefined || this.now() - this.told < EVERY) return;
    this.tell(this.at, total > 0 ? Math.min(1, done / total) : 0, done, total);
  };
  /** The work ended: how long each step took. */
  end(): StepTimes { this.close(); this.at = undefined; return this.took; }

  private close(): void {
    const now = this.now();
    if (this.at !== undefined) this.took[this.at] = (this.took[this.at] ?? 0) + now - this.since;
    this.since = now;
  }
  private tell(step: Step, part: number, done?: number, total?: number): void {
    this.told = this.now();
    this.show({ step, percent: this.percentAt(step, part), done, total });
  }
  /** It never goes back, and the whole is only of who ended. */
  private percentAt(step: Step, part: number): number | undefined {
    const last = this.last;
    if (last === undefined || this.whole <= 0) return undefined;
    const before = STEPS.slice(0, STEPS.indexOf(step)).reduce((sum, one) => sum + (last[one] ?? 0), 0);
    this.percent = Math.max(this.percent, Math.min(99, Math.floor((before + part * (last[step] ?? 0)) / this.whole * 100)));
    return this.percent;
  }
}

/** The line that `ntsc compile --live` writes for who started it, among its answers. */
export const PROGRESS = "@progress ";
export const progressMessage = (state: ProgressState): string => `${PROGRESS}${JSON.stringify(state)}\n`;
export function readProgress(line: string): ProgressState | undefined {
  if (!line.startsWith(PROGRESS)) return undefined;
  const state: ProgressState = JSON.parse(line.slice(PROGRESS.length));
  // Of a compiler that has a step that this one does not know.
  return Object.hasOwn(TITLES, state.step) ? state : undefined;
}

export function durationText(milliseconds: number): string {
  const seconds = Math.floor(milliseconds / 1000);
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}
export function progressText({ step, percent, done, total }: ProgressState, elapsed: number): string {
  const { title, unit } = TITLES[step];
  return [
    title,
    ...percent === undefined ? [] : [`${percent}%`],
    ...unit === undefined || done === undefined || total === undefined ? [] : [`${done} de ${total} ${unit}`],
    durationText(elapsed),
  ].join(" · ");
}

export interface Terminal {
  readonly isTTY?: boolean;
  readonly columns?: number;
  readonly write: (text: string) => unknown;
}
/** Writes at once: the compiler does not go back to the loop of events until it ends. A reader that is late loses a line, and nothing waits for it. */
export function writeNow(file: number, text: string): void {
  try { writeSync(file, text); } catch { /* the next one says more */ }
}
export const errorTerminal: Terminal = {
  get isTTY() { return process.stderr.isTTY === true && process.env.TERM !== "dumb"; },
  get columns() { return process.stderr.columns; },
  write: (text) => writeNow(2, text),
};

const ERASE = "\r\u001b[K";
/** One line that is written again in a terminal. In a file it is a line for each step, if `lines`, and nothing else. */
export class ProgressView {
  private drawn = "";
  private said: Step | undefined;
  constructor(private readonly out: Terminal, private readonly name: string, private readonly lines: boolean) {}

  /** Whether anybody sees it. */
  get active(): boolean { return this.out.isTTY === true || this.lines; }

  show(state: ProgressState, elapsed: number): void {
    if (this.out.isTTY === true) {
      // A line that goes on in the next one is not erased.
      const text = `[${this.name}] ${progressText(state, elapsed)}`.slice(0, (this.out.columns || 80) - 1);
      if (text === this.drawn) return;
      this.drawn = text;
      this.out.write(ERASE + text);
    } else if (this.lines && state.step !== this.said) {
      this.said = state.step;
      this.out.write(`[${this.name}] ${TITLES[state.step].title} (${durationText(elapsed)})\n`);
    }
  }
  /** Before anything else is written. */
  clear(): void {
    if (this.drawn === "") return;
    this.drawn = "";
    this.out.write(ERASE);
  }
  /** The compilation is over, and the next one says its steps again. */
  stop(): void {
    this.clear();
    this.said = undefined;
  }
  end(elapsed: number): void {
    this.stop();
    if (this.active) this.out.write(`[${this.name}] pronto em ${durationText(elapsed)}\n`);
  }
}

type Print = (...what: unknown[]) => void;
/** What is printed in the middle of a compilation, by whoever it is, comes out whole and in a line of its own. */
export function clearBeforePrints(view: ProgressView, to: { log: Print; warn: Print; error: Print } = console): void {
  const { log, warn, error } = to;
  const cleared = (print: Print): Print => (...what) => { view.clear(); print.apply(to, what); };
  to.log = cleared(log);
  to.warn = cleared(warn);
  to.error = cleared(error);
}
