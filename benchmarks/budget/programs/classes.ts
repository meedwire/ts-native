import { console } from "native:console";
interface Shape { area(): number }
class Box implements Shape {
  constructor(protected readonly width: number, protected readonly height: number) {}
  area(): number { return this.width * this.height; }
}
class Frame extends Box {
  constructor(width: number, height: number, private readonly edge: number) { super(width, height); }
  override area(): number { return super.area() - (this.width - this.edge) * (this.height - this.edge); }
}
interface Point { x: number; y: number }
let total = 0;
let last: Point = { x: 0, y: 0 };
for (let i = 0; i < 1000000; i++) {
  const shape: Shape = i % 3 === 0 ? new Frame(i % 90 + 4, i % 70 + 4, 2) : new Box(i % 50, i % 30);
  last = { x: last.x + 1, y: shape.area() };
  total = (total + last.y + last.x) % 1000003;
}
console.log(`${total}`);
