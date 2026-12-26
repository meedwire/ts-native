export enum Rpc { OK, CANCELLED, UNKNOWN = 7, NEXT, NEGATIVE = -1, HALF = 1 / 2 }
enum Kind { Text = "text", Mixed = 3 }
export const enum Flag { None = 0, Read = 1 << 0, Write = 1 << 1, Both = Read | Write }
export { Kind, Kind as Sort };
