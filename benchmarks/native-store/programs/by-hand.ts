import { console } from "native:console";
import { Set } from "native:set";
interface S { n: number; add(by: number): void }
type Told = (now: S) => void;
const told = new Set<Told>();
const change = (part: Partial<S>): void => { state = { ...state, ...part }; for (const one of told) one(state); };
let state: S = { n: 0, add: (by) => change({ n: state.n + by }) };
told.add((now) => console.log(String(now.n)));
state.add(2);
