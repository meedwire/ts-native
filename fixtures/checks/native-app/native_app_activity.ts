// A program that is no app on screen: it is not the one in front, listening and giving up are accepted, and no address comes.
import { console } from "native:console";
import { isActive, onActiveChange } from "@meedwire/native-app/activity";
import { onLink } from "@meedwire/native-app/links";

const heard: string[] = [];
const stopActivity = onActiveChange((active: boolean): void => { heard.push(String(active)); });
const stopLinks = onLink((address: string): void => { heard.push(address); });
console.log("active " + String(isActive()) + " heard " + String(heard.length));
stopActivity();
stopLinks();
console.log("NATIVE_APP_ACTIVITY_DONE");
