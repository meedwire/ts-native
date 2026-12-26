/* Test-only WinRT host: exercises the DLL ABI without React Native or Hermes. */
#include <windows.h>
#include <winstring.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef struct Object { void **vtable; } Object;
typedef HRESULT (WINAPI *Call1)(void *, void *);
typedef HRESULT (WINAPI *Call2)(void *, void *, void *);
typedef HRESULT (WINAPI *Invoke)(void *, void *, void *, void *, void *);
static void *module_delegate;
static void *method_delegate;
static const char *request;
static char response[65536];
static int reader_position, resolved, rejected, registrations;
static int failed;
static HMODULE tested_dll;
static LONG CALLBACK report_exception(EXCEPTION_POINTERS *exception) {
  CONTEXT *state = exception->ContextRecord;
  fprintf(stderr, "WINRT_EXCEPTION code=%lx dll=%p rva=%llx rip=%llx rsp=%llx rax=%llx rcx=%llx rdx=%llx rdi=%llx rsi=%llx\n",
    exception->ExceptionRecord->ExceptionCode, tested_dll,
    state->Rip - (DWORD64)tested_dll, state->Rip, state->Rsp,
    state->Rax, state->Rcx, state->Rdx, state->Rdi, state->Rsi);
  return EXCEPTION_CONTINUE_SEARCH;
}
#define CHECK(condition) do { if (!(condition)) { fprintf(stderr, "CHECK_FAILED line=%d\n", __LINE__); failed = 1; return E_FAIL; } } while (0)

static HSTRING string(const char *value) {
  WCHAR wide[65536];
  int length = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, value, -1, wide, 65536);
  HSTRING result = NULL;
  if (!length || FAILED(WindowsCreateString(wide, length - 1, &result))) abort();
  return result;
}
static int matches(HSTRING value, const char *expected) {
  UINT32 length;
  const WCHAR *wide = WindowsGetStringRawBuffer(value, &length);
  char bytes[65536];
  int size = WideCharToMultiByte(CP_UTF8, 0, wide, length, bytes, 65535, NULL, NULL);
  bytes[size] = 0;
  return strcmp(bytes, expected) == 0;
}
static HRESULT WINAPI add_module(void *self, HSTRING name, void *delegate) {
  (void)self;
  CHECK(name != NULL && delegate != NULL);
  module_delegate = delegate;
  return S_OK;
}
static HRESULT WINAPI add_method(void *self, HSTRING name, INT32 kind, void *delegate) {
  (void)self;
  CHECK(matches(name, "invoke"));
  CHECK(kind == 3 && delegate != NULL);
  method_delegate = delegate;
  registrations++;
  return S_OK;
}
static HRESULT WINAPI next_argument(void *self, unsigned char *result) {
  (void)self;
  *result = reader_position++ == 0;
  return S_OK;
}
static HRESULT WINAPI value_type(void *self, INT32 *result) { (void)self; *result = 3; return S_OK; }
static HRESULT WINAPI read_string(void *self, HSTRING *result) { (void)self; *result = string(request); return S_OK; }
static HRESULT WINAPI write_string(void *self, HSTRING value) {
  (void)self;
  UINT32 length;
  const WCHAR *wide = WindowsGetStringRawBuffer(value, &length);
  int size = WideCharToMultiByte(CP_UTF8, 0, wide, length, response, sizeof(response)-1, NULL, NULL);
  CHECK(size > 0 || length == 0);
  response[size] = 0;
  return S_OK;
}
static HRESULT WINAPI begin_end(void *self) { (void)self; return S_OK; }
static HRESULT WINAPI property(void *self, HSTRING value) { (void)self; (void)value; return S_OK; }
static HRESULT WINAPI resolve_result(void *self, void *writer) { (void)self; (void)writer; resolved++; return S_OK; }
static HRESULT WINAPI reject_result(void *self, void *writer) { (void)self; (void)writer; rejected++; return S_OK; }

int main(int argc, char **argv) {
  if (argc != 5) { fprintf(stderr, "Usage: smoke module.dll ModuleName request expected\n"); return 2; }
  AddVectoredExceptionHandler(1, report_exception);
  fputs("WINRT_SMOKE_LOAD\n", stderr);
  HMODULE dll = LoadLibraryA(argv[1]);
  tested_dll = dll;
  fputs("WINRT_SMOKE_LOADED\n", stderr);
  if (!dll) { fprintf(stderr, "LoadLibrary failed=%lu\n", GetLastError()); return 3; }
  typedef HRESULT (WINAPI *GetFactory)(HSTRING, void **);
  GetFactory get_factory = (GetFactory)GetProcAddress(dll, "DllGetActivationFactory");
  if (!get_factory) return 4;
  char class_name[256];
  snprintf(class_name, sizeof(class_name), "%s.ReactPackageProvider", argv[2]);
  HSTRING name = string(class_name);
  Object *factory = NULL, *provider = NULL;
  fputs("WINRT_SMOKE_FACTORY\n", stderr);
  HRESULT status = get_factory(name, (void **)&factory);
  WindowsDeleteString(name);
  if (FAILED(status) || !factory) return 5;
  status = ((Call1)factory->vtable[6])(factory, &provider);
  if (FAILED(status) || !provider) return 6;

  void *package_table[9] = {0}; package_table[7] = add_module;
  Object package_builder = { package_table };
  status = ((Call1)provider->vtable[6])(provider, &package_builder);
  if (FAILED(status) || !module_delegate) return 7;
  void *builder_table[12] = {0}; builder_table[9] = add_method;
  Object builder = { builder_table };
  void *module = NULL;
  status = ((Call2)((Object *)module_delegate)->vtable[3])(module_delegate, &builder, &module);
  if (FAILED(status) || !module || registrations != 1 || !method_delegate) return 8;

  void *reader_table[13] = {0};
  reader_table[6] = value_type; reader_table[8] = next_argument; reader_table[9] = read_string;
  Object reader = { reader_table };
  void *writer_table[16] = {0};
  writer_table[10] = write_string; writer_table[11] = begin_end; writer_table[12] = property;
  writer_table[13] = begin_end; writer_table[14] = begin_end; writer_table[15] = begin_end;
  Object writer = { writer_table };
  void *resolve_table[4] = {0}; resolve_table[3] = resolve_result;
  void *reject_table[4] = {0}; reject_table[3] = reject_result;
  Object resolve_callback = { resolve_table }, reject_callback = { reject_table };
  fputs("WINRT_SMOKE_INVOKE\n", stderr);
  request = argv[3];
  for (int iteration = 0; iteration < 100; iteration++) {
    reader_position = 0; response[0] = 0;
    status = ((Invoke)((Object *)method_delegate)->vtable[3])(method_delegate,
      &reader, &writer, &resolve_callback, &reject_callback);
    if (FAILED(status) || rejected || strcmp(response, argv[4]) != 0) {
      fprintf(stderr, "INVOKE_FAILED iteration=%d hr=%lx rejected=%d response=%s\n", iteration, (long)status, rejected, response);
      return 9;
    }
  }
  if (failed || resolved != 100) return 10;
  puts("RN_MODULE_WINRT_OK activation=1 registration=1 promises=100");
  return 0;
}
