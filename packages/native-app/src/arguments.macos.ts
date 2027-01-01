import { NSProcessInfo } from "apple:Foundation";
export function argumentsOf(): readonly string[] { return NSProcessInfo.processInfo.arguments; }
