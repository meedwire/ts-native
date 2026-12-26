/** What the keys of private names (`#x`) begin with; parser/private-name.ts makes them. */
export const PRIVATE_MARK = "__ntsc_#";

/** The key of `[Symbol.iterator]`: like a private name, no list of keys has it. */
export const ITERATOR_KEY = `${PRIVATE_MARK}@@iterator`;
/** And of `[Symbol.asyncIterator]`. */
export const ASYNC_ITERATOR_KEY = `${PRIVATE_MARK}@@asyncIterator`;
/** And of `[Symbol.dispose]` and `[Symbol.asyncDispose]`. */
export const DISPOSE_KEY = `${PRIVATE_MARK}@@dispose`;
export const ASYNC_DISPOSE_KEY = `${PRIVATE_MARK}@@asyncDispose`;

/** Whether a key is of a private name, its accessor included (`__ntsc_get___ntsc_#x@...`). */
export function isPrivateKey(key: string): boolean {
  return key.includes(PRIVATE_MARK);
}

/** The key as the program writes it, for a message. */
export function writtenKey(key: string): string {
  return key.replace(/^.*__ntsc_(#[^@]+)@[0-9a-f]{8}$/, "$1");
}
