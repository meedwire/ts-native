// The other processes of the app, as the locks see them. A phone runs an app in one: the line inside it is all there is.
import type { Claim, LockSystem } from "./locks-types.ts";

const mine: Claim = { isTaken: (): boolean => true, letGo: (): void => {} };
export const system: LockSystem = { claim: (): Claim => mine, changes: async (): Promise<void> => {}, poke: (): void => {} };
