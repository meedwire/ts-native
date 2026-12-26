import { Map } from "native:map";

const m = new Map<number, number>();
m.set(1, 10);
m.set(2, 20);
const v = m.get(1);
const h = m.has(2);
const s = m.size;
const done = (v ?? 0) + (h ? 1 : 0) + s;

