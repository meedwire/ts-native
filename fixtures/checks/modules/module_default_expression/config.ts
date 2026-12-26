import { console } from "native:console";

// Evaluated in module order, before the importer's own statements.
console.log("config module runs");
const port = 8080;
export default { host: "localhost", port: port + 1 };
