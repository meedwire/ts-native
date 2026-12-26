import { console } from "native:console";
import "native:string";

// A property DECLARED as a field (interface member) and IMPLEMENTED by a getter of a class that matches it
// structurally. JavaScript calls the getter; the compiler reads the declared type as a SLOT, which a getter class
// does not have (garbage, SIGSEGV: KNOWN_ISSUES §266). The divergence is a COMPILE ERROR, where the object enters
// the type (`const v: HasRules = new Impl()`, an argument): declare `get rules()` in the type or use a field.
// Expected to fail to compile (feature-matrix `unsupported`, mode compile).

interface HasRules {
  readonly rules: string[];
  readonly label: string;
}

class Impl {
  private readonly list: string[] = ["a", "b"];
  get rules(): string[] {
    return this.list;
  }
  get label(): string {
    return "impl:" + this.list.length;
  }
}

const viaInterface: HasRules = new Impl();
console.log("rules", viaInterface.rules.length, viaInterface.rules.join(","));
console.log("label", viaInterface.label);

function describe(source: HasRules): string {
  return source.label + "/" + source.rules.length;
}
console.log("param", describe(new Impl()));

const viaClass = new Impl();
console.log("class", viaClass.rules.length, viaClass.label);
