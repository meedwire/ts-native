/**
 * native-image at -O2 against libjpeg-turbo (djpeg, cjpeg), ImageIO (sips) and ffmpeg on a 4000x3000 picture made here.
 * Prints wall time and peak memory of each process, and how much the package adds to a binary.
 *
 *   bun benchmarks/native-image/measure.ts
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { compileCommand } from "../../scripts/lib/compile-cmd.ts";

const ROOT = resolve(import.meta.dir, "../..");
// Inside the repository, so that the program finds the package by its name.
const sources = mkdtempSync(join(ROOT, "benchmarks/native-image/.made-"));
const folder = mkdtempSync(join(tmpdir(), "native-image-bench-"));
const at = (name: string): string => join(folder, name);

function run(command: string, args: string[]): string {
  const result = spawnSync(command, args, { cwd: ROOT, encoding: "utf8", maxBuffer: 1 << 26 });
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")}: ${result.stderr || result.stdout}`);
  return result.stdout;
}

/** Wall time and the largest resident size of one process, by /usr/bin/time. */
function measure(label: string, command: string, args: string[]): void {
  const result = spawnSync("/usr/bin/time", ["-l", command, ...args], { encoding: "utf8", maxBuffer: 1 << 28 });
  if (result.status !== 0) throw new Error(`${label}: ${result.stderr}`);
  const seconds = /([\d.]+) real/.exec(result.stderr)?.[1], memory = Number(/(\d+)\s+maximum resident set size/.exec(result.stderr)?.[1]);
  const inside = command.startsWith(folder) ? result.stdout.trim().replaceAll("\n", "; ") : "";
  console.log(`| ${label} | ${seconds} s | ${Math.round(memory / 1048576)} MB | ${inside} |`);
}

function compile(source: string, name: string): string {
  const out = at(name);
  run("bun", [...compileCommand().slice(1), source, "-o", out, "-O2"]);
  return out;
}

try {
  // A photograph has gradients, edges and grain: ffmpeg's test pattern with noise has all three.
  run("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "testsrc2=size=4000x3000,noise=alls=6:allf=u", "-frames:v", "1", "-pix_fmt", "rgb24", at("photo.ppm")]);
  run("cjpeg", ["-quality", "85", "-outfile", at("photo.jpg"), at("photo.ppm")]);
  run("cjpeg", ["-quality", "85", "-progressive", "-outfile", at("progressive.jpg"), at("photo.ppm")]);
  run("sips", ["-s", "format", "png", at("photo.jpg"), "--out", at("photo.png")]);
  for (const name of ["photo.jpg", "progressive.jpg", "photo.png"]) console.log(`${name}: ${(statSync(at(name)).size / 1048576).toFixed(1)} MB`);

  const codec = compile("benchmarks/native-image/codec.ts", "codec");
  console.log("\n| what | wall | peak memory | inside the program |\n| --- | ---: | ---: | --- |");
  for (const file of ["photo.jpg", "progressive.jpg", "photo.png"]) {
    measure(`native-image decode ${file}`, codec, ["decode", at(file)]);
  }
  measure("djpeg photo.jpg", "djpeg", ["-outfile", at("out.ppm"), at("photo.jpg")]);
  measure("djpeg progressive.jpg", "djpeg", ["-outfile", at("out.ppm"), at("progressive.jpg")]);
  measure("djpeg -nosimd photo.jpg", "env", ["JSIMD_FORCENONE=1", "djpeg", "-outfile", at("out.ppm"), at("photo.jpg")]);
  measure("sips jpg to bmp", "sips", ["-s", "format", "bmp", at("photo.jpg"), "--out", at("out.bmp")]);
  measure("ffmpeg png to raw", "ffmpeg", ["-v", "error", "-y", "-i", at("photo.png"), "-f", "rawvideo", at("out.raw")]);
  measure("native-image decode + resize to 1/4", codec, ["resize", at("photo.jpg")]);
  measure("sips resize to 1000", "sips", ["-z", "750", "1000", at("photo.jpg"), "--out", at("small.jpg")]);
  measure("native-image decode + encodeJpeg 85", codec, ["jpeg", at("photo.jpg"), at("ours.jpg")]);
  measure("djpeg | cjpeg 85", "sh", ["-c", `djpeg '${at("photo.jpg")}' | cjpeg -quality 85 > '${at("theirs.jpg")}'`]);
  measure("native-image decode + encodePng", codec, ["png", at("photo.jpg"), at("ours.png")]);
  measure("sips jpg to png", "sips", ["-s", "format", "png", at("photo.jpg"), "--out", at("theirs.png")]);
  // What the program wrote at full size is right: our PNG (the compiled decoder's pixels, through our deflate) holds
  // djpeg's pixels, and djpeg reads our JPEG.
  run("djpeg", ["-outfile", at("expected.ppm"), at("photo.jpg")]);
  run("ffmpeg", ["-v", "error", "-y", "-i", at("ours.png"), "-f", "rawvideo", "-pix_fmt", "rgb24", at("ours.rgb")]);
  const expected = readFileSync(at("expected.ppm")), ours = readFileSync(at("ours.rgb"));
  if (!ours.equals(expected.subarray(expected.length - ours.length)) || ours.length !== 4000 * 3000 * 3) throw new Error("ours.png is not djpeg's picture");
  run("djpeg", ["-outfile", at("ours.ppm"), at("ours.jpg")]);
  console.log("\nours.png holds exactly djpeg's pixels; djpeg reads ours.jpg");
  for (const name of ["ours.jpg", "theirs.jpg", "ours.png", "theirs.png"]) console.log(`${name}: ${(statSync(at(name)).size / 1048576).toFixed(1)} MB`);

  const without = join(sources, "without.ts"), withPackage = join(sources, "with.ts");
  const base = 'import { console } from "native:console";\nimport { readFileSync, writeFileSync } from "native:fs";\nimport process from "native:process";\nconst bytes = readFileSync(process.argv[2] ?? "");\n';
  writeFileSync(without, `${base}writeFileSync(process.argv[3] ?? "", bytes);\nconsole.log(bytes.length);\n`);
  writeFileSync(withPackage, `import { crop, decodeImage, encodeJpeg, encodePng, resize } from "@meedwire/native-image";\n${base}const image = crop(resize(decodeImage(bytes), 10, 10), 0, 0, 5, 5);\nwriteFileSync(process.argv[3] ?? "", encodePng(image));\nconsole.log(encodeJpeg(image, 85).length);\n`);
  const small = statSync(compile(without, "without")).size, large = statSync(compile(withPackage, "with")).size;
  console.log(`\nbinary without: ${Math.round(small / 1024)} KB, with every function: ${Math.round(large / 1024)} KB, added: ${Math.round((large - small) / 1024)} KB`);
} finally {
  rmSync(folder, { recursive: true, force: true });
  rmSync(sources, { recursive: true, force: true });
}
