// One operation of native-image on a file, timed: `codec <operation> <input> [output]`. See README.md.
import { console } from "native:console";
import { readFileSync, writeFileSync } from "native:fs";
import { performance } from "native:performance";
import process from "native:process";
import { decodeImage, encodeJpeg, encodePng, resize } from "@meedwire/native-image";

const operation = process.argv[2] ?? "decode", input = process.argv[3] ?? "", output = process.argv[4] ?? "";
const bytes = readFileSync(input);
let started = performance.now();
const image = decodeImage(bytes);
console.log("decode", image.width, image.height, Math.round(performance.now() - started), "ms");
started = performance.now();
if (operation === "jpeg" || operation === "png") {
  const made = operation === "jpeg" ? encodeJpeg(image, 85) : encodePng(image);
  console.log(operation, made.length, "bytes", Math.round(performance.now() - started), "ms");
  if (output !== "") writeFileSync(output, made);
} else if (operation === "resize") {
  const small = resize(image, image.width >> 2, image.height >> 2);
  console.log("resize", small.width, small.height, Math.round(performance.now() - started), "ms");
}
