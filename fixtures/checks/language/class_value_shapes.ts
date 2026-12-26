// Classes for language_new_class_value: built through a namespace import.
export class Circle {
  radius: number;
  constructor(radius: number) { this.radius = radius; }
  area(): number { return Math.round(3 * this.radius * this.radius); }
}

export class Ring extends Circle {
  inner: number;
  constructor(radius: number, inner: number = 1) {
    super(radius);
    this.inner = inner;
  }
  area(): number { return super.area() - Math.round(3 * this.inner * this.inner); }
}
