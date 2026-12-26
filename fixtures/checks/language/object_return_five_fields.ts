import { console } from "native:console";

type Box = { id: number };
type FiveFields = {
  random: Box;
  sessionId: Box;
  keyShare: Box;
  serverName: string;
  protocol: string;
};

function fromParameters(a: Box, b: Box, c: Box, name: string, selected: string): FiveFields {
  return { random: a, sessionId: b, keyShare: c, serverName: name, protocol: selected };
}

function fromLocals(a: Box, b: Box, c: Box): FiveFields {
  let serverName = "";
  let protocol = "";
  try {
    serverName = "five.example";
    protocol = "h2";
    return { random: a, sessionId: b, keyShare: c, serverName, protocol };
  } catch (error) { throw error; }
}

function requireFive(value: FiveFields, name: string): void {
  if (value.random.id !== 1 || value.sessionId.id !== 2 || value.keyShare.id !== 3 ||
    value.serverName !== "five.example" || value.protocol !== "h2") throw new Error("FIVE_FIELDS_" + name);
}

const a: Box = { id: 1 };
const b: Box = { id: 2 };
const c: Box = { id: 3 };
requireFive(fromParameters(a, b, c, "five.example", "h2"), "PARAMETERS");
console.log("FIVE_PARAMETERS_PASS");
requireFive(fromLocals(a, b, c), "LOCALS");
console.log("FIVE_LOCALS_PASS");
