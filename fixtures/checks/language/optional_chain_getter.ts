// `obj?.getter` calls the getter when there is an object and gives undefined when there is none. It read the
// name as a field, and a getter is none: always undefined. Checked against Node.
import { console } from "native:console";

class Field {
  reads = 0;
  name: string | undefined;
  editable: boolean;
  constructor(name: string | undefined, editable: boolean) {
    this.name = name;
    this.editable = editable;
  }
  get typing(): boolean { this.reads += 1; return this.name !== undefined && this.editable; }
  get next(): Field | undefined { return this.name === "a" ? other : undefined; }
  get size(): number { return this.name === undefined ? 0 : 7; }
}
class Holder {
  screen: Field | undefined;
  asked = 0;
  find(there: boolean): Field | undefined { this.asked += 1; return there ? this.screen : undefined; }
}
const other = new Field("b", false);
const holder = new Holder();
function typing(): number { return holder.screen?.typing === true ? 1 : 0; }

console.log(typing(), holder.screen?.typing === undefined, holder.screen?.size ?? -1);
const field = new Field("a", true);
holder.screen = field;
console.log(typing(), holder.screen?.typing === undefined, holder.screen?.size ?? -1);
// Once each: one read, and what is before the `?.` runs once.
console.log(field.reads, holder.find(true)?.size, holder.find(false)?.size, holder.asked);
// One after the other, and into a field and a getter of what it gives.
console.log(holder.screen?.next?.typing, holder.screen?.next?.name, holder.screen?.next?.next?.size, holder.screen?.next?.next?.name);
if (holder.screen?.typing) console.log("shown");
if (!other?.typing) console.log("hidden", other.reads);
