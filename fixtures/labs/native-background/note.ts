// What the proof reads afterwards: one line for each thing that ran, in the folder of the app, with the process that ran it.
import { console } from "native:console";
import { Date } from "native:date";
import { diskAt } from "@meedwire/native-kv";
import { dataFolder } from "@meedwire/native-app/storage";

const encoder = new TextEncoder(), decoder = new TextDecoder();

export function note(what: string): void {
  console.log("proof: " + what);
  const disk = diskAt(dataFolder() + "/proof.txt");
  try { disk.append(encoder.encode(new Date().toISOString() + " " + what + "\n")); } finally { disk.close(); }
}
export function notes(): string[] {
  const disk = diskAt(dataFolder() + "/proof.txt");
  try {
    const bytes = disk.read();
    return bytes === undefined ? [] : decoder.decode(bytes).trimEnd().split("\n");
  } finally { disk.close(); }
}
