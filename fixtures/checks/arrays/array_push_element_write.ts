import { console } from "native:console";

// Regressao: escrita indexada em array crescido por push era um NO-OP
// SILENCIOSO. ntsc_get_property sempre teve o caminho de array, mas
// ntsc_set_property so percorria shape-keys — e um Array nao tem shape-key,
// entao a escrita caia no retorno vazio. Arrays LITERAIS passavam porque o
// emitter resolve o slot estaticamente e nem chama o runtime.
let failures = 0;

function expectEq(label: string, actual: number, expected: number): void {
  if (actual !== expected) {
    console.log("FAIL " + label + " expected=" + expected + " actual=" + actual);
    failures = failures + 1;
  }
}

const literal: number[] = [10, 20, 30];
literal[1] = 99;
expectEq("literal", literal[1] as number, 99);

const grown: number[] = [];
grown.push(10);
grown.push(20);
grown.push(30);
grown[1] = 99;
expectEq("pushed.0", grown[0] as number, 10);
expectEq("pushed.1", grown[1] as number, 99);
expectEq("pushed.2", grown[2] as number, 30);

const mixed: number[] = [];
mixed.push(1);
mixed[0] = 7;
mixed.push(2);
expectEq("mixed.0", mixed[0] as number, 7);
expectEq("mixed.1", mixed[1] as number, 2);

const dyn: number[] = [];
let i = 0;
while (i < 3) { dyn.push(i); i = i + 1; }
let j = 1;
dyn[j] = 42;
expectEq("dynamic.1", dyn[1] as number, 42);
expectEq("dynamic.2", dyn[2] as number, 2);

const bounds: number[] = [];
bounds.push(5);
bounds[9] = 123;
expectEq("oob.keeps.value", bounds[0] as number, 5);

const strs: string[] = [];
strs.push("a");
strs.push("b");
strs[0] = "z";
if ((strs[0] as string) !== "z") {
  console.log("FAIL strings");
  failures = failures + 1;
}

console.log("failures=" + failures);
console.log("ARRAY_PUSH_ELEMENT_WRITE_DONE");
