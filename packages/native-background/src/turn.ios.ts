import { NSTimer } from "apple:Foundation";
export function turnIn(ms: number, run: () => void): void { NSTimer.scheduledTimerWithTimeIntervalRepeatsBlock(ms / 1000, false, (_timer): void => { run(); }); }
