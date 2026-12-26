import { console } from "native:console";
import { JSON } from "native:json";
import { performance } from "native:performance";

type User = {
  id: number;
  name: string;
  active: boolean;
  score: number;
  tags: string[];
  profile: {
    age: number;
  };
};

const sample =
  "{\"id\":7,\"name\":\"Ada\",\"active\":true,\"score\":1.25,\"tags\":[\"ts\",\"native\"],\"profile\":{\"age\":33}}";

let checksum = 0;
const start = performance.now();
let i = 0;
while (i < 12000) {
  const parsed = JSON.parse<User>(sample);
  if (i === 0) console.log("JSON_PARSE_PERF_SAMPLE", parsed.id, parsed.profile.age, parsed.tags.length);
  checksum = checksum + parsed.id + parsed.profile.age + parsed.tags.length;
  i = i + 1;
}
const end = performance.now();

console.log("JSON_PARSE_PERF_CHECKSUM", checksum);
console.log("JSON_PARSE_PERF_NATIVE_MS", end - start);
