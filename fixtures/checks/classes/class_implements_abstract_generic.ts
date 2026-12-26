import "native:string";
import { console } from "native:console";
import { Map } from "native:map";
interface Named { readonly name: string; greet(to: string): string }
interface Sized { size(): number }
class Person implements Named, Sized {
  readonly name: string; private age: number;
  constructor(name: string, age: number) { this.name = name; this.age = age; }
  greet(to: string): string { return `${this.name} -> ${to}`; }
  size(): number { return this.age + 1; }
}
const named: Named = new Person("Ana", 30), sized: Sized = new Person("Bia", 41);
console.log(named.name, named.greet("Leo"), sized.size() * 2);
const people: Named[] = [new Person("a", 1), { name: "b", greet: (to) => `lit ${to}` }];
console.log(people.map((one) => `${one.name}:${one.greet("x")}`).join(" "));

abstract class Shape implements Sized {
  abstract readonly kind: string;
  protected abstract area(): number;
  abstract get sides(): number;
  protected made = 0;
  readonly id: number;
  constructor(id: number) { this.id = id; this.made += 1; }
  size(): number { return this.area() * 10; }
  describe(): string { return `${this.id} ${this.kind} ${this.sides} ${this.area() + 0.5} ${this.made}`; }
  static count(shapes: readonly Shape[]): number { let sum = 0; for (const one of shapes) sum += one.size(); return sum; }
}
class Square extends Shape {
  readonly kind = "quadrado";
  private side: number;
  constructor(id: number, side: number) { super(id); this.side = side; }
  protected area(): number { return this.side * this.side; }
  get sides(): number { return 4; }
}
abstract class Round extends Shape { get sides(): number { return 0; } abstract ratio(): number; }
class Circle extends Round {
  kind: string;
  private r: number;
  constructor(id: number, r: number) { super(id); this.r = r; this.kind = "círculo"; }
  protected area(): number { return 3 * this.r ** 2; }
  ratio(): number { return this.r / 2; }
}
const shapes: Shape[] = [new Square(1, 3), new Circle(2, 1.5)];
for (const one of shapes) console.log(one.describe(), one.size(), one instanceof Round, one instanceof Shape);
console.log(Shape.count(shapes));

class Box<T> {
  private readonly all: T[] = [];
  last: T | undefined = undefined;
  value: T;
  constructor(value: T) { this.value = value; this.all.push(value); }
  put(value: T): this { this.value = value; this.last = value; this.all.push(value); return this; }
  map<U>(change: (value: T) => U): Box<U> { return new Box(change(this.value)); }
  get count(): number { return this.all.length; }
  at(index: number): T | undefined { return this.all[index]; }
  static of<V>(value: V): Box<V> { return new Box(value); }
}
const numbers = new Box(1.5), whole = new Box<number>(3), texts = new Box("a");
numbers.put(numbers.value + 1).put(numbers.value * 4);
console.log(numbers.value + 1, numbers.count, (numbers.at(1) ?? 0) * 2, numbers.last);
whole.put(whole.value + 4); console.log(whole.value % 4, whole.value / 2, whole.map((n) => `${n + 1}`).value.length);
texts.put(texts.value + "b"); console.log(texts.value, texts.map((t) => t.length).value + 1);
interface Point { x: number; y: number }
const points = Box.of<Point>({ x: 1, y: 2 }); points.put({ x: points.value.x + 1.25, y: points.value.y * 3 });
console.log(points.value.x + points.value.y, points.at(0)?.y, points.map((p) => p.x * 2).value);
class Total<T extends { price: number }> {
  private readonly items: readonly T[];
  constructor(items: readonly T[]) { this.items = items; }
  sum(): number { let sum = 0; for (const one of this.items) sum += one.price; return sum; }
  best(): T | null { let best: T | null = null; for (const one of this.items) if (best === null || one.price > best.price) best = one; return best; }
}
console.log(new Total([{ name: "a", price: 1.5 }, { name: "b", price: 4 }]).best()?.name, new Total([{ price: 2 }, { price: 3 }]).sum());
class Pair<A, B = string> { readonly a: A; readonly b: B; constructor(a: A, b: B) { this.a = a; this.b = b; } swap(): Pair<B, A> { return new Pair(this.b, this.a); } }
class Tagged<T> extends Box<T> { readonly tag: string; constructor(value: T, tag: string) { super(value); this.tag = tag; } show(): string { return `${this.tag}=${String(this.value)}`; } }
const pair = new Pair(2, "z").swap(); console.log(pair.a, pair.b + 1, new Tagged(7, "n").put(8).show(), new Tagged(true, "b").count);
interface Store<K, V> { get(key: K): V | undefined; set(key: K, value: V): void }
class Memory<V> implements Store<string, V> { private readonly kept = new Map<string, V>(); get(key: string): V | undefined { return this.kept.get(key); } set(key: string, value: V): void { this.kept.set(key, value); } }
const store: Store<string, Point> = new Memory<Point>(); store.set("p", { x: 5, y: 6 }); console.log((store.get("p")?.x ?? 0) + 1, store.get("q") === undefined);
abstract class Queue<T> { protected items: T[] = []; push(one: T): void { this.items.push(one); this.changed(this.items.length); } protected abstract changed(size: number): void; abstract next(): T | undefined; }
class Fifo<T> extends Queue<T> { sizes = 0; protected changed(size: number): void { this.sizes += size; } next(): T | undefined { return this.items.shift(); } }
const fifo = new Fifo<number>(); fifo.push(4); fifo.push(5.5); const queue: Queue<number> = fifo; console.log((queue.next() ?? 0) + (queue.next() ?? 0), fifo.sizes, queue.next());
