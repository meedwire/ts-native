import { console } from "native:console";
import fs from "native:fs";
console.log(`${fs.existsSync("/tmp")}`);
