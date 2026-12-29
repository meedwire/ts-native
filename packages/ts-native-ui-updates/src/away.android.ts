import { onActiveChange } from "@meedwire/native-app/activity";

/** Out of sight Android ends a process whenever it needs the room. */
export function whenAway(away: () => void, back: () => void): void { onActiveChange((active) => { if (active) back(); else away(); }); }
