import "native:string";

/** RFC 9110's token. */
export function __ntsc_web_is_token(text: string): boolean {
  if (text.byteLength === 0) return false;
  let index = 0;
  while (index < text.byteLength) {
    const code = text.byteAt(index);
    const letter = (code >= 65 && code <= 90) || (code >= 94 && code <= 122) || (code >= 48 && code <= 57);
    // ! # $ % & ' * + - . | ~
    if (!letter && code !== 33 && !(code >= 35 && code <= 39) && code !== 42 && code !== 43 && code !== 45 && code !== 46 && code !== 124 && code !== 126) return false;
    index += 1;
  }
  return true;
}
