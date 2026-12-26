import { console } from "native:console";

let closed = 0;
let evaluated = 0;
let argumentsEvaluated = 0;

class Workspace {
  value = 3;

  close(value: number): void {
    closed += this.value * value;
  }
}

function currentWorkspace(value: Workspace | null): Workspace | null {
  evaluated++;
  return value;
}

function closeArgument(): number {
  argumentsEvaluated++;
  return 7;
}

function run(value: Workspace | null): void {
  try {
    // The method call is deliberately in finally: this must preserve its receiver.
  } finally {
    currentWorkspace(value)?.close(closeArgument());
  }
}

run(new Workspace());
run(null);
console.log(`OPTIONAL_METHOD_FINALLY closed=${closed} receiver=${evaluated} args=${argumentsEvaluated}`);
