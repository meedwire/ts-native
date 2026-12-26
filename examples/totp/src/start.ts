import { startClock } from "./clock.ts";
import { useComputer, type Computer } from "./vault.ts";

export function start(computer: Computer): void {
  useComputer(computer);
  startClock();
}
