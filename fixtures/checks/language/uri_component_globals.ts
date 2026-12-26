// encodeURIComponent/encodeURI/decodeURIComponent/decodeURI: the unescaped sets,
// UTF-8 escapes, decodeURI keeping escaped reserved characters, and the
// URIError of each malformed escape (cut short, not hex, lone continuation,
// overlong, surrogate, truncated, above U+10FFFF). Compared with Node.
import { console } from "native:console";

function show(label: string, run: () => string): void {
  try {
    console.log(label + " -> " + run());
  } catch (error) {
    if (error instanceof Error) console.log(label + " throws " + error.name + ": " + error.message);
  }
}

show("encC ascii", () => encodeURIComponent("abc-_.!~*'() xyz"));
show("encC reserved", () => encodeURIComponent(";/?:@&=+$,#"));
show("enc reserved", () => encodeURI("http://a.b/c d?x=1&y=é#f"));
show("encC utf8", () => encodeURIComponent("é€😀"));
show("encC number", () => encodeURIComponent(12.5));
show("decC", () => decodeURIComponent("a%20b%2Fc%C3%A9%E2%82%AC%F0%9F%98%80"));
show("dec reserved", () => decodeURI("a%20b%2Fc%3F%23%3d%41"));
show("decC bad hex", () => decodeURIComponent("%zz"));
show("decC short", () => decodeURIComponent("abc%4"));
show("decC lone cont", () => decodeURIComponent("%80"));
show("decC overlong", () => decodeURIComponent("%C0%AF"));
show("decC surrogate", () => decodeURIComponent("%ED%A0%80"));
show("decC truncated", () => decodeURIComponent("%E2%82"));
show("decC big", () => decodeURIComponent("%F4%90%80%80"));
show("decC plain", () => decodeURIComponent("plain"));
show("decC plus", () => decodeURIComponent("a+b"));
show("roundtrip", () => decodeURIComponent(encodeURIComponent("x y/z?é")));
