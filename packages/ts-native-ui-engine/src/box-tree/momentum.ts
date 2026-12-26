// What goes on moving after the finger left: the curve Android gives its lists, in px and ms, as a function of time alone.
const RATE = Math.log(0.78) / Math.log(0.9), FRICTION = 0.015, INFLECTION = 0.35;
// px/s at which a throw takes INFLECTION * RATE seconds. 160 px are an inch, 0.84 is how much a list resists.
const COMMON = 9.80665 * 39.37 * 160 * 0.84 * FRICTION / INFLECTION;
export const SLOWEST = 50, FASTEST = 8000;

export function throwTime(speed: number): number { return Math.pow(Math.abs(speed) / COMMON, 1 / (RATE - 1)) * INFLECTION * RATE * 1000; }
export function throwLength(speed: number): number { return speed * throwTime(speed) / 1000 / RATE; }
// How much of the way is behind at `part` of the time, 0 to 1.
export function throwPart(part: number): number { return part >= 1 ? 1 : 1 - Math.pow(1 - part, RATE); }

// The speed of a finger, px/s, from where it was in the last 100 ms: the line closest to all the points.
const SAMPLES = 20, WINDOW = 100;
export class Speed {
  times: number[] = [];
  x: number[] = [];
  y: number[] = [];
  clear(): void { this.times.length = 0; this.x.length = 0; this.y.length = 0; }
  add(time: number, x: number, y: number): void {
    if (this.times.length === SAMPLES) { this.times.shift(); this.x.shift(); this.y.shift(); }
    this.times.push(time);
    this.x.push(x);
    this.y.push(y);
  }
  // A finger that stopped before it left throws nothing.
  along(across: boolean, now: number): number {
    const times = this.times, values = across ? this.x : this.y, end = times.length;
    if (end < 2 || now - times[end - 1]! > 40) return 0;
    let from = end - 1;
    while (from > 0 && now - times[from - 1]! <= WINDOW) from -= 1;
    let n = 0, t = 0, v = 0, tt = 0, tv = 0;
    for (let i = from; i < end; i++) {
      const a = times[i]! - now, b = values[i]! - values[end - 1]!;
      n += 1; t += a; v += b; tt += a * a; tv += a * b;
    }
    const spread = n * tt - t * t, speed = spread > 0 ? (n * tv - t * v) / spread * 1000 : 0;
    return speed > FASTEST ? FASTEST : speed < -FASTEST ? -FASTEST : speed;
  }
}
