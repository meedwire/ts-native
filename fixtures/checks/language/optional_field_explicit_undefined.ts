import { console } from "native:console";

interface Sample {
  values?: number[];
}

function hasValues(sample: Sample): boolean {
  return sample.values !== undefined && sample.values.length !== 0;
}

function isUndefined(sample: Sample): boolean {
  return sample.values === undefined;
}

const explicit: Sample = { values: undefined };
const absent: Sample = {};
const populated: Sample = { values: [7] };

if (hasValues(explicit) || !isUndefined(explicit)) throw new Error("explicit undefined");
if (hasValues(absent) || !isUndefined(absent)) throw new Error("absent optional field");
if (!hasValues(populated) || isUndefined(populated)) throw new Error("present array");
console.log("OPTIONAL_FIELD_EXPLICIT_UNDEFINED_PASS");
