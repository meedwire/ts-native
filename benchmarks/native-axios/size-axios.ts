// The size of a program that asks for one JSON with axios; size-fetch.ts does the same with fetch.
import { console } from "native:console";
import axios from "@meedwire/native-axios";

interface User { id: number; name: string }

async function run(): Promise<void> {
  try {
    console.log((await axios.get<User>("http://127.0.0.1:9/user")).data.name);
  } catch (error) {
    console.log(error instanceof Error ? error.message : "?");
  }
}
void run();
