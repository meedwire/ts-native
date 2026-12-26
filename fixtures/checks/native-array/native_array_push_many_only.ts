import { console } from "native:console";

// Só `push` com vários argumentos e `length`: nada mais no programa puxa o runtime de array,
// então o `__ntsc_array_push_all` precisa ser tecido por causa do próprio push.
const xs: number[] = [];
xs.push(1, 2, 3);
xs.push(4, 5);
console.log("len " + xs.length);
console.log("last " + xs[4]);
