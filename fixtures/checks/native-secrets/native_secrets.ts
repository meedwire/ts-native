// The secrets of the person, the same check on macOS and on Windows. The service is only of this check.
import "native:string";
import { console } from "native:console";
import { readSecret, removeSecret, writeSecret } from "@meedwire/native-secrets";

const SERVICE = "dev.tsnative.check.secrets", ACCOUNT = "one";
function same(what: string, got: string, wanted: string): void {
  if (got !== wanted) throw new Error(what + ": " + got + " in the place of " + wanted);
}

removeSecret(SERVICE, ACCOUNT);
same("nothing yet", String(readSecret(SERVICE, ACCOUNT)), "undefined");
writeSecret(SERVICE, ACCOUNT, "{\"a\":\"ção € 😀\"}");
same("written", String(readSecret(SERVICE, ACCOUNT)), "{\"a\":\"ção € 😀\"}");
let long = "";
for (let i = 0; i < 4000; i++) long += "x" + (i % 10);
writeSecret(SERVICE, ACCOUNT, long);
same("written over", readSecret(SERVICE, ACCOUNT) === long ? "same" : "other", "same");
writeSecret(SERVICE, ACCOUNT, "");
same("an empty text", String(readSecret(SERVICE, ACCOUNT)), "");
same("removed", String(removeSecret(SERVICE, ACCOUNT)), "true");
same("removed twice", String(removeSecret(SERVICE, ACCOUNT)), "false");
same("gone", String(readSecret(SERVICE, ACCOUNT)), "undefined");
console.log("NATIVE_SECRETS_DONE");
