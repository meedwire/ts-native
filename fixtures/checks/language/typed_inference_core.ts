import { console } from "native:console";
import "native:string";

interface TypedPerson { name: string; age: number; }
interface OptionalPerson { name: string; age?: number; }
const immutableName = "Fernanda";
let mutableName = "Fernanda";
mutableName = "Ana";
const requiredPerson: TypedPerson = { name: immutableName, age: 32 };
const optionalPerson: OptionalPerson = { name: immutableName };

function getTypedName(user: TypedPerson) { return user.name; }
function getTypedAge(user: OptionalPerson) { return user?.age; }
function getRequiredAge(user: TypedPerson) { return user.age; }
function getMaybeName(present: boolean) { if (present) return immutableName; }

if (getTypedName(requiredPerson) + 1 !== "Fernanda1") throw new Error("INFERRED_STRING_RETURN");
if (getMaybeName(false) !== undefined || getMaybeName(true) !== immutableName) throw new Error("IMPLICIT_UNDEFINED_RETURN");
requiredPerson.age = 1.5;
if (getRequiredAge(requiredPerson) + 32 !== 33.5) throw new Error("INFERRED_FRACTIONAL_RETURN");
if (mutableName !== "Ana" || getTypedName(requiredPerson) !== immutableName) throw new Error("STRING_BINDINGS");
if (getTypedAge(optionalPerson) !== undefined) throw new Error("ABSENT_AGE");
optionalPerson.age = 0;
if (getTypedAge(optionalPerson) !== 0) throw new Error("ZERO_IS_PRESENT");
optionalPerson.age = 32;
if (getTypedAge(optionalPerson) !== 32) throw new Error("PRESENT_AGE");
// const protects the binding; its typed object's fields remain mutable.
requiredPerson.name = mutableName;
if (getTypedName(requiredPerson) !== "Ana") throw new Error("CONST_OBJECT_FIELDS");
console.log("TYPED_INFERENCE_CORE_PASS");
