/** JNI short-name encoding, shared by metadata and executable lowering. */
function encodeJniSegment(segment: string): string {
  let encoded = "";
  // JNI encodes UTF-16 code units, including both halves of surrogate pairs.
  for (let index = 0; index < segment.length; index++) {
    const code = segment.charCodeAt(index);
    const character = segment.charAt(index);
    if ((code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122)) encoded += character;
    else if (character === "_") encoded += "_1";
    else if (character === ";") encoded += "_2";
    else if (character === "[") encoded += "_3";
    else if (character === "/") encoded += "_";
    else encoded += `_0${code.toString(16).padStart(4, "0")}`;
  }
  return encoded;
}

export function buildJniExportName(fqcn: string, methodName: string): string {
  return `Java_${encodeJniSegment(fqcn.replaceAll(".", "/"))}_${encodeJniSegment(methodName)}`;
}
