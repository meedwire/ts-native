// A part that the typed parse cannot read is refused by the compiler: read without the schema, the fields would not be in their places.
import { console } from "native:console";
import { JSON } from "native:json";

interface Circle { kind: "circle"; radius: number }
interface Square { kind: "square"; side: number }
const shapes = JSON.parse<{ list: (Circle | Square)[] }>('{"list":[]}').list;
console.log(shapes.length);
