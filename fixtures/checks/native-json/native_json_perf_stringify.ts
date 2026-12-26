import { console } from "native:console";
import { JSON } from "native:json";
import { performance } from "native:performance";
import "native:string";

type User = {
  id: number;
  name: string;
  active: boolean;
};

const sample: User = {
  id: 7,
  name: "Ada",
  active: true,
};

let checksum = 0;
const start = performance.now();
let i = 0;
while (i < 20000) {
  const text = JSON.stringify(sample);
  if (i === 0) console.log("JSON_PERF_SAMPLE", text);
  checksum = checksum + text.length;
  i = i + 1;
}
const end = performance.now();

console.log("JSON_PERF_CHECKSUM", checksum);
console.log("JSON_PERF_NATIVE_MS", end - start);
