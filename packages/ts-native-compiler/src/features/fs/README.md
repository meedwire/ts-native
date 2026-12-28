# Native Fs Feature Module

Responsabilidade:
- `native:fs` do Node no subconjunto que os programas e os testes portados usam (KNOWN_ISSUES §141):
  - chamadas síncronas: `existsSync`, `statSync`/`lstatSync` (com `throwIfNoEntry`), `fstatSync`, `openSync` (flags do `stringToFlags` do Node e modo), `closeSync`, `readSync`, `writeSync`, `ftruncateSync`, `truncateSync`, `fsyncSync`, `readFileSync`, `writeFileSync`, `appendFileSync`, `mkdirSync` (com `recursive`, que devolve o primeiro diretório criado), `readdirSync` (ordem de bytes, como o `scandir` do libuv; `withFileTypes`), `unlinkSync`, `rmdirSync`, `rmSync` (`force`, `recursive`, `ERR_FS_EISDIR`), `renameSync`;
  - `chmodSync(path, mode)` (número ou string octal; `chmod` do libc nos dois sistemas) e `fs.constants.S_IRWXU/S_IRUSR/S_IWUSR/S_IXUSR/S_IRWXG/S_IRGRP/S_IWGRP/S_IXGRP/S_IRWXO/S_IROTH/S_IWOTH/S_IXOTH` (valores POSIX medidos em macOS e Linux; KNOWN_ISSUES §241);
  - `Stats.atime`/`mtime`/`ctime`/`birthtime` como `Date` (de `native:date`), arredondados do `*Ms` com `Math.round` como o Node, criados na primeira leitura e guardados (`st.mtime === st.mtime`). Custo: o runtime de `Date` (`runtime/stats-dates.ts`) só é tecido quando uma fonte lê uma dessas datas, pelo gancho fraco `__ntsc_fs_hook_date` (§241);
  - formas com callback (`chmod`, `readFile`, `writeFile`, `appendFile`, `stat`, `lstat`, `fstat`, `mkdir`, `readdir`, `unlink`, `rmdir`, `rm`, `rename`, `open`, `close`): a chamada roda na hora e o callback vem numa volta seguinte do laço (`setImmediate`), como a conclusão do thread pool do libuv. Só o `readFile` não segura o laço: o que passa de 64 KB, e o que não é arquivo comum (pipe, diretório), é lido por uma thread do sistema (`runtime/read-file.ts` no programa, `runtime/read-posix.ts` na thread; até quatro de cada vez), tecida só quando um fonte diz `readFile`; o menor é lido na hora, porque acordar a thread demora mais do que ler (KNOWN_ISSUES §532);
  - `ReadStream`/`WriteStream` (`createReadStream`/`createWriteStream`): abrem numa volta seguinte (`'open'`, `'ready'`), leem `highWaterMark` bytes por vez de `start` a `end` (inclusivo), contam `bytesRead`/`bytesWritten` e fecham o descritor no `destroy` (`autoClose`);
  - erros do libuv: `CODE: texto, syscall 'path' -> 'dest'`, com `errno` negativo, `code`, `syscall`, `path` e `dest`.

Fronteira:
- runtime em TS (`runtime/index.ts`), tecido só quando algum fonte importa `native:fs`;
- as chamadas de sistema ficam em `runtime/fs-os.macos.ts` (`stat64`/`lstat64`/`fstat64`, de layout igual no arm64 e no x86_64; o `struct dirent` do `readdir` muda por arquitetura e é lido pelo `uname`). `runtime/fs-os.linux.ts` cobre Linux arm64 (layouts medidos no aparelho; x86_64 não validado, `stat` lança lá); `runtime/fs-os.ts` é o fallback: no Android e nas demais plataformas toda operação lança, até os layouts serem provados lá;
- caminho e conteúdo são strings de bytes (contrato de string do ts-native);
- fora do contrato: `fs.promises`, `watch`, `access`, links simbólicos, `chown`/`utimes`, `mkdtemp`, `realpath`, `copyFile` e `bigint` (stats em bigint).

Contrato:
- este módulo deve cumprir o contrato em `feature.contract.json`.
