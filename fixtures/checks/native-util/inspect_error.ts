// native:util inspect de Error como o Node para um erro SEM frames: o ts-native
// nao tem stack trace, entao a forma e a que o Node usa quando `stack` nao tem
// "\n    at": `[Name: message]` seguido das propriedades proprias (code etc.) entre
// chaves. O Node recebe `stack = String(error)` para chegar na mesma entrada.
import { inspect } from "native:util";
import { console } from "native:console";
import "native:string";

class HttpError extends Error {
  code: string;
  constructor(message: string, code: string) {
    super(message);
    this.name = "HttpError";
    this.code = code;
  }
}
function plain(message: string): Error {
  const error = new Error(message);
  error.stack = String(error);
  return error;
}
const coded = new HttpError("boom", "E_BOOM");
coded.stack = String(coded);
const typed = new TypeError("bad");
typed.stack = String(typed);
console.log(inspect(plain("x")));
console.log(inspect(plain("")));
console.log(inspect(coded));
console.log(inspect(typed));
console.log(inspect({ error: plain("nested") }));
console.log(inspect([plain("in array")]));
