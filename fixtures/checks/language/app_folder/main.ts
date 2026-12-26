// Folders named `app` and `routes` are folders like any other in a program that has no router.
import { console } from "native:console";
import { two } from "./app/other.ts";
import { paths } from "./routes/list.ts";

console.log(two + 1, paths.join(","));
