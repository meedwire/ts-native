import { console } from "native:console";
import { Map } from "native:map";
const seen = new Map<string, number>();
seen.set("a", 1);
console.log(`${seen.get("a")}`);
