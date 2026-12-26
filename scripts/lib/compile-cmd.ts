/**
 * Comando de compilacao dos scripts: `cli.ts compile` local, ou `scripts/dev/remote-compile.ts compile`
 * (celular/PC ociosos + link no Mac) quando `NTSC_REMOTE=1` ou o script recebeu `--remote`.
 * Mesma linha de comando e mesmo artefato nos dois; padrao continua local.
 */
export function remoteWanted(argv: string[] = process.argv): boolean {
  return process.env.NTSC_REMOTE === "1" || argv.includes("--remote");
}

/** `["bun", "run", ..., "compile"]`: acrescente `<entrada> -o <saida> ...`. */
export function compileCommand(argv: string[] = process.argv): string[] {
  return remoteWanted(argv) ? ["bun", "run", "scripts/dev/remote-compile.ts", "compile"] : ["bun", "run", "cli.ts", "compile"];
}
