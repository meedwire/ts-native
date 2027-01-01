// The other processes of the app. A phone runs an app in one process: there is nobody else to tell.
import type { Link } from "./channel-types.ts";

export const link: Link = { tellOthers: (): void => {}, hear: (): void => {} };
