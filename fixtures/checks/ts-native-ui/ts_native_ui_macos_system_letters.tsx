import { console } from "native:console";
import { macLetters } from "@meedwire/ts-native-ui-macos/system-letters";
import { checkSystemLetters } from "./system_letters_cases.tsx";

checkSystemLetters(macLetters(), "#fff07e");
console.log("TS_NATIVE_UI_MACOS_SYSTEM_LETTERS_DONE");
