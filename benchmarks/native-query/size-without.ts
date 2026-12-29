// What `size-with.ts` uses of the language, without the package.
import { console } from "native:console";
import { Date } from "native:date";
import { Map } from "native:map";
import { Set } from "native:set";
import "native:string";
import { setTimeout } from "native:timers";

const cache = new Map<string, Set<number>>();
setTimeout(async () => { cache.set("one", new Set<number>([await 1])); console.log(cache.get("one")?.size, Date.now() > 0); }, 0);
