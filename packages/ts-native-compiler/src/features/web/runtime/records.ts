/** The kinds of record a transport posts (mailbox.ts), and what they carry. */
/** aux: the status. Bytes: name NUL value NUL, for each header. Of a wire (wire.ts): it is connected. */
export const WEB_HEAD = 1;
/** Bytes of the body, already without content coding; the bytes of a wire as they come. */
export const WEB_DATA = 2;
/** The answer is complete; the other side of the wire sends no more. */
export const WEB_END = 3;
/** aux: the system's code. Bytes: what the system says of it. */
export const WEB_ERROR = 4;
/** One write of a wire left. */
export const WEB_WRITTEN = 5;
