import { console } from "native:console";
import Library, { area, Named } from "./library.ts";
import { twice } from "./other.ts";

const shape: Library.Shape = { side: 3 };
console.log(Library.area(shape), area(shape), Named.area(Library.unit), twice(shape));
console.log(Library.first(["a", "b"], "none"), Library.first<number>([], 7));
