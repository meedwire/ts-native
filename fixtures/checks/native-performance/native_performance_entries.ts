import { console } from "native:console";
import { performance } from "native:performance";

const names = (all: { name: string; entryType: string }[]): string => all.map((one) => `${one.entryType} ${one.name}`).join(", ");

performance.mark("start"); performance.mark("middle"); performance.mark("end"); performance.mark("end");
performance.measure("all", "start", "end");
performance.measure("tail", "middle");
console.log(performance.getEntries().length, names(performance.getEntriesByType("mark")));
console.log(names(performance.getEntriesByType("measure")), names(performance.getEntriesByName("end")), names(performance.getEntriesByName("all", "mark")) === "");

const starts = performance.getEntries().map((one) => one.startTime);
console.log("in order", starts.every((time, at) => at === 0 || starts[at - 1]! <= time), performance.getEntriesByName("all")[0]!.duration >= 0);

let refused = false;
try { performance.measure("wrong", "nobody"); } catch { refused = true; }
console.log("unknown mark", refused);

performance.clearMarks("end"); console.log(names(performance.getEntriesByType("mark")), performance.getEntries().length);
performance.clearMeasures("all"); console.log(names(performance.getEntriesByType("measure")));
performance.clearMarks(); performance.clearMeasures(); console.log(performance.getEntries().length);
