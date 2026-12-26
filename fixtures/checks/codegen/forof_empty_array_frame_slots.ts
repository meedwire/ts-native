// for...of over an array that starts empty and grows by push, with a body that
// needs many frame slots: the frame planner counted the body once per element
// known at compile time (none for `[]`), and the function failed to compile with
// 'local slot budget exceeded'. The emitter runs one indexed loop. Compared with Node.
import { console } from "native:console";
import "native:string";

function pack(count: number): number[] {
  const records: number[] = [];
  let index = 0;
  while (index < count) {
    records.push(index);
    index += 1;
  }
  const out: number[] = [];
  for (const value of records) {
    out.push(Math.max(value + 0, Number("0"), parseInt("0", 10)));
    out.push(Math.max(value + 1, Number("1"), parseInt("1", 10)));
    out.push(Math.max(value + 2, Number("2"), parseInt("2", 10)));
    out.push(Math.max(value + 3, Number("3"), parseInt("3", 10)));
    out.push(Math.max(value + 4, Number("4"), parseInt("4", 10)));
    out.push(Math.max(value + 5, Number("5"), parseInt("5", 10)));
    out.push(Math.max(value + 6, Number("6"), parseInt("6", 10)));
    out.push(Math.max(value + 7, Number("7"), parseInt("7", 10)));
    out.push(Math.max(value + 8, Number("8"), parseInt("8", 10)));
    out.push(Math.max(value + 9, Number("9"), parseInt("9", 10)));
    out.push(Math.max(value + 10, Number("10"), parseInt("10", 10)));
    out.push(Math.max(value + 11, Number("11"), parseInt("11", 10)));
    out.push(Math.max(value + 12, Number("12"), parseInt("12", 10)));
    out.push(Math.max(value + 13, Number("13"), parseInt("13", 10)));
    out.push(Math.max(value + 14, Number("14"), parseInt("14", 10)));
    out.push(Math.max(value + 15, Number("15"), parseInt("15", 10)));
    out.push(Math.max(value + 16, Number("16"), parseInt("16", 10)));
    out.push(Math.max(value + 17, Number("17"), parseInt("17", 10)));
    out.push(Math.max(value + 18, Number("18"), parseInt("18", 10)));
    out.push(Math.max(value + 19, Number("19"), parseInt("19", 10)));
    out.push(Math.max(value + 20, Number("20"), parseInt("20", 10)));
    out.push(Math.max(value + 21, Number("21"), parseInt("21", 10)));
    out.push(Math.max(value + 22, Number("22"), parseInt("22", 10)));
    out.push(Math.max(value + 23, Number("23"), parseInt("23", 10)));
    out.push(Math.max(value + 24, Number("24"), parseInt("24", 10)));
    out.push(Math.max(value + 25, Number("25"), parseInt("25", 10)));
    out.push(Math.max(value + 26, Number("26"), parseInt("26", 10)));
    out.push(Math.max(value + 27, Number("27"), parseInt("27", 10)));
    out.push(Math.max(value + 28, Number("28"), parseInt("28", 10)));
    out.push(Math.max(value + 29, Number("29"), parseInt("29", 10)));
    out.push(Math.max(value + 30, Number("30"), parseInt("30", 10)));
    out.push(Math.max(value + 31, Number("31"), parseInt("31", 10)));
    out.push(Math.max(value + 32, Number("32"), parseInt("32", 10)));
    out.push(Math.max(value + 33, Number("33"), parseInt("33", 10)));
    out.push(Math.max(value + 34, Number("34"), parseInt("34", 10)));
    out.push(Math.max(value + 35, Number("35"), parseInt("35", 10)));
    out.push(Math.max(value + 36, Number("36"), parseInt("36", 10)));
    out.push(Math.max(value + 37, Number("37"), parseInt("37", 10)));
    out.push(Math.max(value + 38, Number("38"), parseInt("38", 10)));
    out.push(Math.max(value + 39, Number("39"), parseInt("39", 10)));
  }
  return out;
}

const result = pack(3);
console.log("length " + result.length + " first " + result[0] + " last " + result[result.length - 1]);
