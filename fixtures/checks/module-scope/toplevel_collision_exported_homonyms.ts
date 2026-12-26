import { console } from "native:console";
import { LIMIT, Server, createServer } from "./toplevel_collision_exported_homonyms_a";
import { LIMIT as LIMIT_B, Server as ServerB, createServer as createServerB } from "./toplevel_collision_exported_homonyms_b";
import * as moduleB from "./toplevel_collision_exported_homonyms_b";

// Homonymous exported functions, classes and consts from two modules keep
// their own module's meaning whether imported directly, aliased or by namespace.
const a = createServer();
const b = createServerB(7);
const direct = new Server();
const aliased = new ServerB(9);
const viaNamespace = moduleB.createServer(3);
if (a.kind !== "a:server" || direct.kind !== "a:server") throw new Error("HOMONYM_A " + a.kind + direct.kind);
if (b.kind !== "b:server" || b.port !== 7 || aliased.port !== 9) throw new Error("HOMONYM_B " + b.kind + b.port);
if (viaNamespace.kind !== "b:server" || viaNamespace.port !== 3) throw new Error("HOMONYM_NAMESPACE");
if (LIMIT + LIMIT_B !== 42 || moduleB.LIMIT !== 31) throw new Error("HOMONYM_CONST");
console.log("TOPLEVEL_EXPORTED_HOMONYMS_PASS");
