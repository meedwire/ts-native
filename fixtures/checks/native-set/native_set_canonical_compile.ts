import { Set } from "native:set";

const s = new Set<number>();
s.add(1);
s.add(2);
const h = s.has(2);
const d = s.delete(3);
const z = s.size;
const done = (h ? 1 : 0) + (d ? 1 : 0) + z;
