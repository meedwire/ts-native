/* Harness de TESTE (C so aqui, nunca no produto): carrega uma DLL gerada pelo ntsc e
 * chama cada simbolo `int fn(void)` pelo nome, imprimindo `nome=resultado`. Saida != 0
 * se algum resultado for diferente de 0 (convencao das fixtures: 0 = passou). */
#include <windows.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static HMODULE g_dll;

/* Falha dentro da DLL: imprime codigo, endereco (relativo a DLL) e o endereco acessado. */
static LONG WINAPI report_crash(EXCEPTION_POINTERS *info) {
  EXCEPTION_RECORD *r = info->ExceptionRecord;
  fprintf(stderr, "EXCECAO 0x%08lx em dll+0x%llx", r->ExceptionCode,
          (unsigned long long)((char *)r->ExceptionAddress - (char *)g_dll));
  if (r->NumberParameters >= 2) fprintf(stderr, " acesso=%llu endereco=0x%llx", (unsigned long long)r->ExceptionInformation[0], (unsigned long long)r->ExceptionInformation[1]);
  fprintf(stderr, " rsp=0x%llx\n", (unsigned long long)info->ContextRecord->Rsp);
  fflush(stderr);
  return EXCEPTION_EXECUTE_HANDLER;
}

int main(int argc, char **argv) {
  if (argc < 3) { fprintf(stderr, "uso: loader <dll> <fn>...\n"); return 2; }
  HMODULE dll = LoadLibraryA(argv[1]);
  if (!dll) { fprintf(stderr, "LoadLibrary falhou (%lu)\n", GetLastError()); return 3; }
  g_dll = dll;
  SetUnhandledExceptionFilter(report_crash);
  int bad = 0;
  for (int i = 2; i < argc; i++) {
    /* `nome` chama int fn(void); `nome=0x...` chama long long fn(long long) com a palavra
     * inteira de 64 bits (bits altos sujos incluidos: a ABI da Microsoft deixa indefinidos
     * os 32 bits altos de um parametro de 32 bits). */
    char *equals = strchr(argv[i], '=');
    if (equals) *equals = 0;
    void *symbol = (void *)GetProcAddress(dll, argv[i]);
    if (!symbol) { printf("%s=SIMBOLO_AUSENTE\n", argv[i]); bad = 1; continue; }
    fflush(stdout);
    long long r;
    if (equals) r = ((long long (*)(long long))symbol)((long long)strtoull(equals + 1, NULL, 0));
    else r = ((int (*)(void))symbol)();
    printf("%s=%lld\n", argv[i], r);
    if (r != 0) bad = 1;
  }
  fflush(stdout);
  return bad;
}
