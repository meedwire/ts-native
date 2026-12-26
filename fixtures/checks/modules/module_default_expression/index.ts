import { console } from "native:console";
import config from "./config.ts";
import scale from "./scale.ts";
import greeting, { punctuation } from "./greeting.ts";
import answer from "./answer.ts";
import * as answers from "./answer.ts";

// `export default <expression>`: object literal, arrow function, existing
// binding, arithmetic, and the namespace's `default` member. Checked against Node.
console.log("object " + config.host + ":" + config.port);
console.log("function " + scale(7, 6));
console.log("binding " + greeting + punctuation);
console.log("value " + answer + " namespace " + answers.default);
console.log("MODULE_DEFAULT_EXPRESSION_DONE");
