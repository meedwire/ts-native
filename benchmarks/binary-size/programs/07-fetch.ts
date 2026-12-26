import { console } from "native:console";
async function main(): Promise<void> {
  const answer = await fetch("https://example.com/");
  console.log(`${answer.status}`);
}
void main();
