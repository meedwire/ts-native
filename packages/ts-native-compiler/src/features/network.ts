/** What a program that reaches the network needs of the system: the answer of each feature that is one way to it (`androidPermissions`). */
const INTERNET = ["android.permission.INTERNET"] as const;

/** `used`: by the program itself. A runtime also takes the sockets of native:net to read a pipe, and that is not the network. */
export const networkPermissions = (used: boolean): readonly string[] => used ? INTERNET : [];
