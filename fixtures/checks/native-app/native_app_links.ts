// What `openLink` refuses, before it asks anything of the system.
import "native:string";
import { console } from "native:console";
import { openLink } from "@meedwire/native-app";

for (const address of ["file:///bin/ls", "C:\\Windows\\notepad.exe", "notepad", "", "https:", "javascript:1", "https://a b"]) {
  let said = "opened";
  try { openLink(address); } catch (error) { said = error instanceof Error ? error.message : ""; }
  if (said !== "native-app: only http, https, mailto, tel and sms are opened: " + address) throw new Error(address + ": " + said);
}
console.log("NATIVE_APP_LINKS_DONE");
