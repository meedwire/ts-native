// The queue of the tags that wait for their event: the same in every system, and with no system in it.
//
// What is about to run is written as if it had failed, with the hour of the next try, and only then runs: a program that dies in the middle, or a
// system that takes it away, leaves what is right behind.
import { JSON } from "native:json";
import { Map } from "native:map";
import type { System } from "./system.ts";

/** How many times one is tried, and the wait before the second; each other wait is `WAIT_GROWS` times the last. The numbers are the ones of Chrome. */
export const TRIES = 3, FIRST_WAIT = 5 * 60_000, WAIT_GROWS = 3;
/** With no network, how long until an app that is open looks again. */
const LOOK_AGAIN = 30_000;
/** After the word of the system that the program ends, how long until it starts something by itself, if it is still there. */
const RESTS = 10_000;

interface Job {
  id: number;
  tag: string;
  /** The time between two runs; `undefined` for a `sync`, which is over when it is done. */
  every?: number;
  tries: number;
  at: number;
  /** How many times it was asked for: one that is asked for again while it runs has to run again. */
  asked: number;
}
interface Queue {
  next: number;
  /** If the program has a service worker, which is what the events are for. */
  active: boolean;
  jobs: Job[];
}

/** Sends the event of a tag, and ends when all that it waits for has: a rejection is a failure. */
export type Fire = (tag: string, periodic: boolean, lastChance: boolean) => Promise<void>;

export function saying(error: unknown): string { return error instanceof Error ? error.message : "it threw what is not an Error"; }

export class Engine {
  private readonly system: System;
  private readonly fire: Fire;
  // What is running, each with what ends when it has nothing more to do.
  private readonly running = new Map<number, Promise<void>>();
  private stopped = false;
  private leave: () => void = (): void => {};
  private works = false;
  private restsUntil = 0;

  constructor(system: System, fire: Fire) {
    this.system = system;
    this.fire = fire;
  }

  /** From here on this program is the one that runs the queue. */
  begin(): void {
    this.works = true;
    this.plan();
  }

  isActive(): boolean { return this.read().active; }
  activate(): void { this.change((queue): void => { queue.active = true; }); }
  /** Takes out all that waits. What is running goes to its end. */
  clear(): void {
    this.change((queue): void => { queue.active = false; queue.jobs = []; });
    this.plan();
  }

  tags(periodic: boolean): string[] { return this.read().jobs.filter((job) => (job.every !== undefined) === periodic).map((job) => job.tag); }

  /** Runs `tag` once, as soon as there is a network. */
  add(tag: string): void {
    const now = this.system.now();
    this.change((queue): void => {
      const old = queue.jobs.find((job) => job.tag === tag && job.every === undefined);
      if (old === undefined) queue.jobs.push({ id: queue.next++, tag, tries: 0, at: now, asked: 1 });
      else {
        old.asked++;
        old.tries = 0;
        old.at = now;
      }
    });
    this.goOn();
  }
  /** Runs `tag` each `every` ms. An app asks for the same at each opening: what was already going to run does not wait again. */
  addPeriodic(tag: string, every: number): void {
    const now = this.system.now();
    this.change((queue): void => {
      const old = queue.jobs.find((job) => job.tag === tag && job.every !== undefined);
      if (old === undefined) queue.jobs.push({ id: queue.next++, tag, every, tries: 0, at: now + every, asked: 1 });
      else {
        old.at += every - (old.every ?? every);
        old.every = every;
      }
    });
    this.goOn();
  }
  removePeriodic(tag: string): void {
    this.change((queue): void => { queue.jobs = queue.jobs.filter((job) => job.tag !== tag || job.every === undefined); });
    this.plan();
  }

  /** Runs what is due, and ends when nothing is running, or with the word of the system. */
  async work(): Promise<void> {
    this.stopped = false;
    this.restsUntil = 0;
    const left = new Promise<void>((done) => { this.leave = done; });
    this.start();
    // What is running is not told: an event of the web has no way to hear it, and what does not end is tried again.
    while (this.running.size > 0 && !this.hasStopped()) await Promise.race([left, Promise.all([...this.running.values()])]);
  }

  /** The system is about to take the program away. */
  stop(): void {
    this.stopped = true;
    this.restsUntil = this.system.now() + RESTS;
    this.leave();
    this.plan();
  }
  private hasStopped(): boolean { return this.stopped; }

  private read(): Queue {
    const text = this.system.file.read();
    if (text === undefined) return { next: 1, active: false, jobs: [] };
    try { return JSON.parse<Queue>(text); } catch (error) {
      // It is written whole: only a hand from outside leaves it so, and an app that never opens again would be worse.
      this.system.say("the queue could not be read, and starts again empty: " + saying(error));
      return { next: 1, active: false, jobs: [] };
    }
  }

  private change(run: (queue: Queue) => void): void {
    const { file } = this.system;
    file.alone((): void => {
      const queue = this.read();
      run(queue);
      file.write(JSON.stringify(queue));
    });
  }

  private goOn(): void {
    if (this.works && this.system.now() >= this.restsUntil) this.start();
    this.plan();
  }

  // The system is asked for the first moment that is still to come, and an app that is open keeps its own clock.
  private plan(): void {
    const { jobs } = this.read();
    this.system.wakeAt(jobs.length === 0 ? undefined : jobs.reduce((first, job) => Math.min(first, job.at), Infinity));
    if (!this.works) return;
    const now = this.system.now(), online = this.system.isOnline();
    // What is running is looked at when it ends.
    const next = jobs.reduce((first, job) => this.running.has(job.id) ? first : Math.min(first, job.at <= now && !online ? now + LOOK_AGAIN : job.at), Infinity);
    this.system.later((): void => {
      this.stopped = false;
      this.start();
      this.plan();
    }, Math.max(0, Math.max(next, this.restsUntil) - now));
  }

  private start(): void {
    if (!this.system.isOnline()) return;
    const now = this.system.now();
    for (const { id, at } of this.read().jobs) if (!this.running.has(id) && at <= now) this.running.set(id, this.run(id));
  }

  /** The one of `id` if it is due, already written as failed. One whose program died in its last try is over: a tag that ends the app would come back for ever. */
  private take(id: number): Job | undefined {
    if (!this.system.isOnline()) return undefined;
    const now = this.system.now();
    let taken: Job | undefined;
    this.change((queue): void => {
      const job = queue.jobs.find((one) => one.id === id && one.at <= now);
      if (job === undefined) return;
      if (job.every === undefined && job.tries >= TRIES) {
        queue.jobs = queue.jobs.filter((one) => one !== job);
        this.system.say("\"" + job.tag + "\" is given up: the program ended in the middle of try " + TRIES + " of " + TRIES);
        return;
      }
      job.tries++;
      job.at = now + (job.every ?? FIRST_WAIT * WAIT_GROWS ** (job.tries - 1));
      taken = job;
    });
    return taken;
  }

  private async run(id: number): Promise<void> {
    // Who asked goes on first: what runs is not a part of the call that asked for it.
    await Promise.resolve();
    try {
      for (let job = this.take(id); job !== undefined; job = this.stopped ? undefined : this.take(id)) {
        this.plan();
        await this.runOne(job);
      }
    } catch (error) { this.system.say("the queue stopped: " + saying(error)); }
    this.running.delete(id);
    this.plan();
  }

  private async runOne({ id, tag, every, tries, asked }: Job): Promise<void> {
    // One that comes back by itself has always another chance.
    const once = every === undefined, lastChance = once && tries >= TRIES;
    let ended = once;
    try { await this.fire(tag, !once, lastChance); } catch (error) {
      ended = lastChance;
      this.system.say("\"" + tag + "\" failed" + (once ? ", try " + tries + " of " + TRIES : "") + ": " + saying(error));
    }
    if (ended) this.change((queue): void => { queue.jobs = queue.jobs.filter((job) => job.id !== id || job.asked !== asked); });
  }
}
