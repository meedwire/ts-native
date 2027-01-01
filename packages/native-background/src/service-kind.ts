// What a service may be for. The names are the ones of Android, which is the system that asks for them, written as the rest of the web.
/** The kinds that this system does not have, each with what to do instead. An app that asks for one of these does not compile for it. */
export type Unavailable = Record<never, string>;
