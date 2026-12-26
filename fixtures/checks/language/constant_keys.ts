// A key written as a constant is the key itself: object, destructuring, spread, methods and class members (KNOWN_ISSUES §441).
import "native:string";
import { console } from "native:console";
import { WARN, Names } from "./constant_keys_modules/keys.ts";
const ERROR = "erro-a", ONE = 1, PLAIN = "nome";
const messages = { [ERROR]: "texto a", [WARN]: 2, [ONE]: true, [Names.first]: [1, 2], ["solto"]: null, ultimo: 0.5 };
console.log(messages["erro-a"], messages["aviso-b"] + 1, messages[ONE], messages.primeiro.length, messages.solto, messages.ultimo * 2, messages[ERROR].length);
interface Row { nome: string; idade: number; "com espaço": number }
const row: Row = { idade: 3, [PLAIN]: "Ana", "com espaço": 4 };
console.log(row.nome, row.idade + 1, row["com espaço"] + 1);
const { [PLAIN]: taken, idade } = row; console.log(taken, idade);
const wide = { ...row, [PLAIN]: "Bia", [ERROR]: 9 }; console.log(wide.nome, wide.idade, wide["erro-a"]);
const does = { [PLAIN]: (n: number): number => n + 1, [ERROR](n: number): number { return n * 2; } };
console.log(does.nome(1), does[ERROR](4));
class Keyed { [PLAIN] = "campo"; "com espaço" = 5; [ERROR](): number { return this["com espaço"] + 1; } get [WARN](): string { return this.nome + "!"; } }
const keyed = new Keyed(); console.log(keyed.nome, keyed["com espaço"], keyed[ERROR]());
