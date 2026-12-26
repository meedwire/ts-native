import { console } from "native:console";
async function step(value: number): Promise<number> { return value + 1; }
async function main(): Promise<void> {
  let total = 0;
  for (let i = 0; i < 100000; i++) {
    try {
      total += await step(i % 5);
      if (i % 100 === 0) throw new Error("again");
    } catch (error) { total += error instanceof Error ? 1 : 0; }
  }
  console.log(`${total}`);
}
void main();
