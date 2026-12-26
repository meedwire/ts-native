import { console } from "native:console";
import { parallel } from "native:threads";
async function main(): Promise<void> {
  const squares = await parallel([1, 2, 3], (value: number) => value * value);
  console.log(`${squares[2]}`);
}
void main();
