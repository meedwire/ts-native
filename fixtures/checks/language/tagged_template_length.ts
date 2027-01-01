import { console } from "native:console";
import "native:string";

function none(strings: TemplateStringsArray): number { return strings.length; }
function one(strings: TemplateStringsArray, value: number): string {
  const size = strings.length;
  return `${strings[0]}${value}${strings[1]} ${size} ${strings.length + strings.raw.length}`;
}
function raws(strings: TemplateStringsArray, ...values: number[]): string {
  const raw = strings.raw;
  let text = "";
  for (let i = 0; i < raw.length; i += 1) text += `[${raw[i]!}]${i < values.length ? values[i]! : ""}`;
  return `${text} ${strings.length} ${raw.length}`;
}
const wide = (strings: TemplateStringsArray, ...values: string[]): boolean => strings.length === values.length + 1;

console.log(none`alone`, one`a${1}b`);
console.log(raws`x\n${1}y\t${2}z`);
console.log(raws`only`, wide`${"a"}${"b"}`, wide``);
