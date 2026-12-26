// A `const` alias of a native module's default import keeps its members:
// `a.ok(...)` is a call of the runtime function, whether the alias is in the
// same file, in another module that does not import native:assert, renamed on
// import, or an alias of an alias; and the namespace import and the program's
// own module (an object) keep theirs too. Before, the alias was the bare
// function `assert.ok`: `typeof a.ok` was "undefined" and `a.ok(false)` printed
// "attempted to call non-function" and did not throw, so every assert behind
// the alias passed. Compared with Node.
import { console } from "native:console";
import assertModule from "native:assert";
import * as assertNamespace from "native:assert";
import ownDefault, * as ownNamespace from "./lib.ts";
import { assert as imported, twice as chained } from "./lib.ts";
import { assert as renamed } from "./lib.ts";
import { assert } from "./lib.ts";
import { early } from "./early.ts";

function threw(fn: () => void): string {
  try {
    fn();
    return "no throw";
  } catch (error) {
    return "threw";
  }
}

const local: typeof assertModule = assertModule;
const chain = local;
const ns: typeof assertNamespace = assertNamespace;
const ownAlias: typeof ownDefault = ownDefault;
const space: typeof ownNamespace = ownNamespace;

console.log("direct " + typeof assertModule.ok + " " + threw(() => assertModule.ok(false)));
console.log("local " + typeof local.ok + " " + threw(() => local.ok(false)) + " " + threw(() => local.ok(true)));
console.log("chain " + typeof chain.strictEqual + " " + threw(() => chain.strictEqual(1, 2)));
console.log("strict " + threw(() => local.strict.equal(1, "1")) + " " + threw(() => assertModule.equal(1, "1")));
console.log("module " + typeof imported.ok + " " + threw(() => imported.ok(false)));
console.log("renamed " + threw(() => renamed.deepStrictEqual({ a: 1 }, { a: 2 })));
console.log("chained " + threw(() => chained.notStrictEqual(1, 1)));
console.log("call " + threw(() => local(false)) + " " + threw(() => imported(false)));
console.log("namespace " + typeof ns.ok + " " + threw(() => ns.ok(false)));
console.log("own " + typeof ownAlias.own + " " + ownAlias.own() + " " + space.own() + " " + typeof space.default.own);
const check: (value: boolean) => void = local;
console.log("callback " + threw(() => [true, false].forEach(check)));

// The alias keeps its name (`assert`) in this module while another module binds a native `assert` of its own.
console.log("early " + early);
console.log("direct " + threw(() => assert(false)) + " " + threw(() => assert(false, "message")) + " " + threw(() => assert(true)));
console.log("members " + threw(() => assert.ok(false)) + " " + threw(() => assert.strictEqual(1, 2)) + " " + threw(() => assert.strictEqual(1, 1)));
const viaCallback: (value: boolean) => void = assert;
console.log("shared " + threw(() => [true, false].forEach(viaCallback)));
