import { console } from "native:console";

type Variant = { kind: "first"; payload: number } | { other: number };

function select(value: Variant): number {
  if ("kind" in value) return value.payload;
  return value.other;
}

let keyCalls = 0;
let receiverCalls = 0;
let evaluationStep = 0;
function key(): string {
  keyCalls++;
  if (++evaluationStep !== 1) throw new Error("IN_OPERATOR_KEY_ORDER");
  return "kind";
}
function receiver(): Variant {
  receiverCalls++;
  if (++evaluationStep !== 2) throw new Error("IN_OPERATOR_RECEIVER_ORDER");
  return { kind: "first", payload: 17 };
}

if (!(key() in receiver()) || keyCalls !== 1 || receiverCalls !== 1 || evaluationStep !== 2) {
  throw new Error("IN_OPERATOR_EVALUATION");
}
if (select({ kind: "first", payload: 23 }) !== 23 || select({ other: 41 }) !== 41) {
  throw new Error("IN_OPERATOR_UNION_GUARD");
}

const presentUndefined: { present: undefined } = { present: undefined };
const empty: {} = {};
if (!("present" in presentUndefined) || "missing" in presentUndefined || "present" in empty) {
  throw new Error("IN_OPERATOR_OBJECT_PRESENCE");
}
const optionalAbsent: { item?: number } = {};
const optionalPresent: { item?: number } = { item: undefined };
if ("item" in optionalAbsent || !("item" in optionalPresent)) {
  throw new Error("IN_OPERATOR_OPTIONAL_PRESENCE");
}
const multipleOptional: { first?: number; second?: number } = { second: undefined };
if ("first" in multipleOptional || !("second" in multipleOptional)) {
  throw new Error("IN_OPERATOR_OPTIONAL_BIT_INDEX");
}

const values: number[] = [8, 9];
let numericKeyCalls = 0;
function numericKey(): number { numericKeyCalls++; return 1; }
if (!("length" in values) || !(0 in values) || !("1" in values) ||
  !(numericKey() in values) || numericKeyCalls !== 1 || 2 in values ||
  "01" in values || "-1" in values || "1.0" in values) {
  throw new Error("IN_OPERATOR_ARRAY_PRESENCE");
}
const numbered = { 2: "two" };
if (!(2 in numbered) || 3 in numbered) throw new Error("IN_OPERATOR_NUMERIC_OBJECT_KEY");

console.log("IN_OPERATOR_PASS");
