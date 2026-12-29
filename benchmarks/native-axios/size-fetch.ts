// The size of a program that asks for one JSON with fetch; size-axios.ts does the same with axios.
import { console } from "native:console";
import { JSON } from "native:json";

interface User { id: number; name: string }

async function run(): Promise<void> {
  try {
    const response = await fetch("http://127.0.0.1:9/user");
    console.log(JSON.parse<User>(await response.text()).name);
  } catch (error) {
    console.log(error instanceof Error ? error.message : "?");
  }
}
void run();
