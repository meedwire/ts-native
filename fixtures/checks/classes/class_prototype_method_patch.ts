// `C.prototype.m = f` replaces method m for the instances made after it (the
// class's method table, which `new` copies), inherited methods included, and
// `C.prototype.m.call(x)` calls the class's own m on x. Compared with Node.
// (An instance made BEFORE the assignment keeps the old method: KNOWN_ISSUES §118.)
import { console } from "native:console";

class Base {
  greet(): string { return "base"; }
  twice(): string { return this.greet() + "+" + this.greet(); }
  label(): string { return "B"; }
}
class Child extends Base {
  label(): string { return "C"; }
}

Child.prototype.greet = function (this: Child): string { return "patched:" + this.label(); };
const child = new Child();
const base = new Base();
console.log(child.greet(), child.twice(), base.greet(), base.twice());
console.log(Base.prototype.greet.call(child), Base.prototype.label.call(child), Child.prototype.label.call(base));

Base.prototype.label = function (this: Base): string { return "B2"; };
const base2 = new Base();
console.log(base2.label(), base2.twice(), new Child().label());
