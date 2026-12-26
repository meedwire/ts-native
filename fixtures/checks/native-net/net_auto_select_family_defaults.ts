// net.getDefaultAutoSelectFamily / setDefaultAutoSelectFamily and the attempt
// timeout (default 250; an int32 >= 1, raised to 10 below 10), with Node's
// validation errors. Compared with Node.
import net from "native:net";
import { console } from "native:console";
import "native:string";

function attempt(label: string, run: () => void): void {
  try {
    run();
    console.log(label + " ok");
  } catch (error) {
    const code = error instanceof Error && "code" in error ? String(error.code) : "?";
    console.log(label + " " + code + " " + (error instanceof Error ? error.message : ""));
  }
}

console.log("defaults " + net.getDefaultAutoSelectFamily() + " " + net.getDefaultAutoSelectFamilyAttemptTimeout());
net.setDefaultAutoSelectFamilyAttemptTimeout(5);
console.log("raised " + net.getDefaultAutoSelectFamilyAttemptTimeout());
net.setDefaultAutoSelectFamilyAttemptTimeout(300);
console.log("set " + net.getDefaultAutoSelectFamilyAttemptTimeout());
attempt("zero", (): void => net.setDefaultAutoSelectFamilyAttemptTimeout(0));
attempt("fraction", (): void => net.setDefaultAutoSelectFamilyAttemptTimeout(1.5));
// @ts-expect-error: a string on purpose (the test checks the error)
attempt("string", (): void => net.setDefaultAutoSelectFamilyAttemptTimeout("x"));
net.setDefaultAutoSelectFamily(false);
console.log("family " + net.getDefaultAutoSelectFamily());
// @ts-expect-error: a number on purpose (the test checks the error)
attempt("number family", (): void => net.setDefaultAutoSelectFamily(1));
