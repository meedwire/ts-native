// The methods that copy, flatten and change a list, and a spread in any method of a list.
import { console } from "native:console";
import "native:string";
const nested: (number | (number | number[])[])[] = [1, [2, [3, 4]], 5];
console.log(nested.flat().length, nested.flat(0).length, nested.flat(2).join("-"), [[1], [], [2, 3]].flat().join());
console.log([1, 2, 3].flatMap((x) => (x === 2 ? [] : [x, x * 10])).join(), ["a b", "c"].flatMap((t) => t.split(" ")).join("|"));
const list = [3, 1, 2];
console.log(list.toReversed().join(), list.toSorted().join(), list.toSorted((a, b) => b - a).join(), list.with(-1, 9).join(), list.join());
console.log(list.toSpliced(1, 1).join(), list.toSpliced(1).join(), list.toSpliced(0, 0, 7, 8).join(), list.toSpliced(-1, 5, 6).join(), list.toString());
console.log(["a", "b", "c"].reduceRight((all, one) => all + one), [1, 2, 3].reduceRight((all, one, at) => all * 10 + one * at, 0));
console.log([1, 2, 3, 4, 5].copyWithin(0, 3).join(), [1, 2, 3, 4, 5].copyWithin(1, 0, 3).join(), [1, 2, 3, 4, 5].copyWithin(-2, 0).join());
const more = [7, 8], cut: [number, number] = [0, 2], one: [number] = [1];
console.log(list.concat(...[more, more]).join(), list.unshift(...more), list.splice(...cut).join(), list.join(), list.slice(...cut).join(), list.at(...one));
console.log(list.push(...more, 5), list.indexOf(...one), list.join(), list.splice(1, ...one, ...more).join(), list.join());
const count = 12.5, on = list.length > 0;
console.log(count.valueOf() + 1, on.valueOf() ? "on" : "off");
function outcome(run: () => unknown): string { try { run(); return "nothing"; } catch (error) { return error instanceof RangeError ? "range" : error instanceof TypeError ? "type" : "other"; } }
const none: number[] = [];
console.log(outcome(() => list.with(9, 1)), outcome(() => none.reduce((a, b) => a + b)), outcome(() => none.reduceRight((a, b) => a + b)));
