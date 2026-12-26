import { console } from "native:console";
import { module } from "native:react";

// The declaration is read by the compiler and leaves the program: nothing of it runs.
module({ name: "Example", library: "example", methods: [{ name: "generate", parameters: [{ name: "milliseconds", type: "double" }], result: "string" }] });

export function generate(milliseconds: number): string { return "code " + milliseconds; }
console.log(generate(30));
