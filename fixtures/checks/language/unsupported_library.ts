// What the library of TypeScript declares and ts-native does not have: each use is refused with what to write in its place (KNOWN_ISSUES §678).
import { console } from "native:console";
const words = new Intl.Segmenter("pt-BR");
const shared = new SharedArrayBuffer(8);
Atomics.load(new Int32Array(1), 0);
class Box { value = 1; }
const isMap = (value: Box | string): boolean => value instanceof Map;
function first<T>(items: T[]): T | undefined { return items[0]; }
const firstNumber = first<number>;
const boxed = Object("a");
const cause = { cause: 1 };
const lost = new Error("a", cause);
const pairs = /(?<n>\d)/d.exec("1")?.indices?.groups;
