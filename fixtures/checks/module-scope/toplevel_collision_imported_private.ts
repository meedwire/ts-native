import { console } from "native:console";
import { importedCollision } from "./toplevel_collision_imported_private_a";
import { privateCollisionResult } from "./toplevel_collision_imported_private_b";

if (importedCollision() + privateCollisionResult() !== 42) {
  throw new Error("TOPLEVEL_IMPORTED_PRIVATE_COLLISION");
}
console.log("TOPLEVEL_IMPORTED_PRIVATE_COLLISION_PASS");
