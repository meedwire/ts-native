/* Test harness (C is allowed in test harnesses only, never in the product): compiles every HLSL file of a
 * manifest with D3DCompile from the system's d3dcompiler_47.dll and prints one verdict per shader.
 *
 *   zig cc -target x86_64-windows-gnu -O2 hlsl-check.c -o hlsl-check.exe
 *   hlsl-check.exe <dir> [-v] [-f<hex flags>]        (reads <dir>\manifest.txt; written by tools/hlsl-dump.ts)
 *
 * Manifest lines, tab separated:
 *   SHADER <file> <entry> <profile>      compile; "OK" only without errors and without any warning
 *   EXPECT <file> <path> <offset>        the reflection of the shader must place the constant buffer
 *                                        member `path` (dotted for struct members) at byte `offset`
 * Warnings are printed even when D3DCompile succeeds (S_OK). Two built-in controls prove the check can fail:
 * a shader that truncates a vector (warning X3206) and an invalid one (error). */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <windows.h>

typedef struct ID3DBlob ID3DBlob;
typedef struct { HRESULT (__stdcall *QueryInterface)(ID3DBlob *, const void *, void **); ULONG (__stdcall *AddRef)(ID3DBlob *);
                 ULONG (__stdcall *Release)(ID3DBlob *); void *(__stdcall *GetBufferPointer)(ID3DBlob *);
                 SIZE_T (__stdcall *GetBufferSize)(ID3DBlob *); } BlobVtbl;
struct ID3DBlob { const BlobVtbl *v; };

typedef HRESULT (__stdcall *CompileFn)(const void *src, SIZE_T len, const char *name, const void *defines, void *include,
                                       const char *entry, const char *target, UINT f1, UINT f2, ID3DBlob **code, ID3DBlob **err);
typedef HRESULT (__stdcall *ReflectFn)(const void *data, SIZE_T len, const GUID *iid, void **out);

/* ID3D11ShaderReflection and friends, as vtables of untyped slots (d3d11shader.h order). */
typedef struct Refl Refl;
typedef struct Cb Cb;
typedef struct Var Var;
typedef struct Typ Typ;
struct Refl { void **v; };
struct Cb { void **v; };
struct Var { void **v; };
struct Typ { void **v; };

static const GUID IID_Refl = { 0x8d536ca1, 0x0cca, 0x4956, { 0xa8, 0x37, 0x78, 0x69, 0x63, 0x75, 0x55, 0x84 } };

static CompileFn compileFn;
static ReflectFn reflectFn;
static int verbose;
static UINT extraFlags; /* -f<hex>: D3DCompile flags added to the verdict compile (experiments) */

static char *readAll(const char *path, SIZE_T *len) {
  FILE *f = fopen(path, "rb");
  if (!f) return NULL;
  fseek(f, 0, SEEK_END);
  long n = ftell(f);
  fseek(f, 0, SEEK_SET);
  char *buf = (char *)malloc((size_t)n + 1);
  if (fread(buf, 1, (size_t)n, f) != (size_t)n) { fclose(f); free(buf); return NULL; }
  fclose(f);
  buf[n] = 0;
  *len = (SIZE_T)n;
  return buf;
}

/* Compiles; returns the bytecode blob (or NULL), the messages in `msg` (malloc'ed, may be empty). */
static ID3DBlob *compile(const char *src, SIZE_T len, const char *name, const char *entry, const char *profile, UINT flags, char **msg, int *failed) {
  ID3DBlob *code = NULL, *err = NULL;
  HRESULT hr = compileFn(src, len, name, NULL, NULL, entry, profile, flags, 0, &code, &err);
  *failed = FAILED(hr);
  if (err) {
    SIZE_T n = err->v->GetBufferSize(err);
    *msg = (char *)malloc(n + 1);
    memcpy(*msg, err->v->GetBufferPointer(err), n);
    (*msg)[n] = 0;
    err->v->Release(err);
  } else {
    *msg = (char *)calloc(1, 1);
  }
  if (*failed && code) { code->v->Release(code); code = NULL; }
  return code;
}

static int countWarnings(const char *msg) {
  int n = 0;
  for (const char *p = msg; (p = strstr(p, "warning X")) != NULL; p += 9) n++;
  return n;
}

static void firstLines(const char *msg, int lines) {
  int shown = 0;
  const char *p = msg;
  while (*p && shown < lines) {
    const char *e = strchr(p, '\n');
    int n = e ? (int)(e - p) : (int)strlen(p);
    if (n > 0) printf("    | %.*s\n", n, p);
    shown++;
    if (!e) break;
    p = e + 1;
  }
}

/* ---- reflection --------------------------------------------------------------------------------------- */

typedef struct { char path[256]; unsigned offset; int found; } Leaf;
static Leaf leaves[4096];
static int nleaves;

typedef HRESULT (__stdcall *GetDescFn)(void *self, void *desc);
typedef void *(__stdcall *PtrByIndexFn)(void *self, UINT i);

static void walkType(Typ *t, const char *prefix, unsigned base) {
  unsigned char desc[64];
  ((GetDescFn)t->v[0])(t, desc);
  unsigned members = *(unsigned *)(desc + 20);
  if (members == 0) return;
  for (unsigned i = 0; i < members; i++) {
    Typ *m = (Typ *)((PtrByIndexFn)t->v[1])(t, i);
    const char *name = ((const char *(__stdcall *)(void *, UINT))t->v[3])(t, i);
    unsigned char md[64];
    ((GetDescFn)m->v[0])(m, md);
    unsigned moff = *(unsigned *)(md + 24);
    char path[256];
    snprintf(path, sizeof path, "%s.%s", prefix, name ? name : "?");
    if (nleaves < 4096) {
      snprintf(leaves[nleaves].path, sizeof leaves[nleaves].path, "%s", path);
      leaves[nleaves].offset = base + moff;
      nleaves++;
    }
    walkType(m, path, base + moff);
  }
}

static void collectLeaves(const void *code, SIZE_T len) {
  nleaves = 0;
  Refl *r = NULL;
  if (FAILED(reflectFn(code, len, &IID_Refl, (void **)&r)) || !r) return;
  unsigned char sd[512];
  memset(sd, 0, sizeof sd);
  ((GetDescFn)r->v[3])(r, sd);
  unsigned ncb = *(unsigned *)(sd + 20);
  for (unsigned i = 0; i < ncb; i++) {
    Cb *cb = (Cb *)((PtrByIndexFn)r->v[4])(r, i);
    unsigned char bd[64];
    ((GetDescFn)cb->v[0])(cb, bd);
    unsigned nvars = *(unsigned *)(bd + 12);
    for (unsigned k = 0; k < nvars; k++) {
      Var *v = (Var *)((PtrByIndexFn)cb->v[1])(cb, k);
      unsigned char vd[64];
      ((GetDescFn)v->v[0])(v, vd);
      const char *vname = *(const char **)vd;
      unsigned start = *(unsigned *)(vd + 8);
      if (nleaves < 4096) {
        snprintf(leaves[nleaves].path, sizeof leaves[nleaves].path, "%s", vname);
        leaves[nleaves].offset = start;
        nleaves++;
      }
      Typ *t = (Typ *)((void *(__stdcall *)(void *))v->v[1])(v);
      walkType(t, vname, start);
    }
  }
  ((ULONG(__stdcall *)(void *))r->v[2])(r);
}

/* ---- main --------------------------------------------------------------------------------------------- */

typedef struct { char file[256]; char path[256]; unsigned offset; } Expect;
static Expect expects[8192];
static int nexpects;

int main(int argc, char **argv) {
  if (argc < 2) { puts("usage: hlsl-check <dir> [-v]"); return 2; }
  for (int i = 2; i < argc; i++) {
    if (strcmp(argv[i], "-v") == 0) verbose = 1;
    else if (strncmp(argv[i], "-f", 2) == 0) extraFlags = (UINT)strtoul(argv[i] + 2, NULL, 16);
  }
  HMODULE dll = LoadLibraryA("d3dcompiler_47.dll");
  if (!dll) { puts("FATAL cannot load d3dcompiler_47.dll"); return 2; }
  compileFn = (CompileFn)GetProcAddress(dll, "D3DCompile");
  reflectFn = (ReflectFn)GetProcAddress(dll, "D3DReflect");
  if (!compileFn || !reflectFn) { puts("FATAL D3DCompile/D3DReflect not found"); return 2; }

  int controlsOk = 1;
  {
    const char *trunc = "float3 main(float4 a : A) : SV_Target { return a; }";
    char *msg; int failed;
    ID3DBlob *c = compile(trunc, strlen(trunc), "control", "main", "ps_5_1", 0, &msg, &failed);
    int w = countWarnings(msg);
    int hasTruncation = strstr(msg, "X3206") != NULL;
    printf("CONTROL truncation: %s (warnings=%d X3206=%d)\n", (!failed && w > 0 && hasTruncation) ? "detected" : "NOT DETECTED", w, hasTruncation);
    if (!(!failed && w > 0 && hasTruncation)) controlsOk = 0;
    if (c) c->v->Release(c);
    free(msg);
    const char *bad = "float4 main() : SV_Target { return undefined_name; }";
    c = compile(bad, strlen(bad), "control", "main", "ps_5_1", 0, &msg, &failed);
    printf("CONTROL invalid: %s\n", failed ? "detected" : "NOT DETECTED");
    if (!failed) controlsOk = 0;
    if (c) c->v->Release(c);
    free(msg);
  }

  char manifestPath[512];
  snprintf(manifestPath, sizeof manifestPath, "%s\\manifest.txt", argv[1]);
  SIZE_T mlen;
  char *manifest = readAll(manifestPath, &mlen);
  if (!manifest) { puts("FATAL cannot read manifest"); return 2; }

  /* first pass: collect EXPECT lines */
  for (char *line = strtok(manifest, "\n"); line; line = strtok(NULL, "\n")) {
    if (strncmp(line, "EXPECT\t", 7) != 0) continue;
    char *f = line + 7, *p = strchr(f, '\t');
    if (!p) continue;
    *p++ = 0;
    char *o = strchr(p, '\t');
    if (!o) continue;
    *o++ = 0;
    if (nexpects < 8192) {
      snprintf(expects[nexpects].file, sizeof expects[nexpects].file, "%s", f);
      snprintf(expects[nexpects].path, sizeof expects[nexpects].path, "%s", p);
      expects[nexpects].offset = (unsigned)atoi(o);
      nexpects++;
    }
  }
  free(manifest);
  manifest = readAll(manifestPath, &mlen);

  int total = 0, ok = 0, failed_n = 0, warned = 0, truncs = 0, layoutOk = 0, layoutBad = 0, layoutMissing = 0;
  for (char *line = strtok(manifest, "\n"); line; line = strtok(NULL, "\n")) {
    if (strncmp(line, "SHADER\t", 7) != 0) continue;
    char *file = line + 7, *entry = strchr(file, '\t');
    if (!entry) continue;
    *entry++ = 0;
    char *profile = strchr(entry, '\t');
    if (!profile) continue;
    *profile++ = 0;
    char path[512];
    snprintf(path, sizeof path, "%s\\%s", argv[1], file);
    SIZE_T len;
    char *src = readAll(path, &len);
    total++;
    if (!src) { printf("FAIL %s: cannot read\n", file); failed_n++; continue; }
    char *msg; int failed;
    ID3DBlob *code = compile(src, len, file, entry, profile, extraFlags, &msg, &failed);
    int w = countWarnings(msg);
    int trunc = strstr(msg, "X3206") != NULL || strstr(msg, "truncation") != NULL;
    if (failed) {
      printf("FAIL %s %s %s\n", file, entry, profile);
      firstLines(msg, 6);
      failed_n++;
    } else if (w > 0) {
      printf("WARN %s %s %s warnings=%d%s\n", file, entry, profile, w, trunc ? " TRUNCATION" : "");
      firstLines(msg, 4);
      warned++;
      if (trunc) truncs++;
    } else {
      if (verbose) printf("OK   %s %s %s\n", file, entry, profile);
      ok++;
    }
    if (code) code->v->Release(code);
    free(msg);

    /* uniform layout: compile again without optimization so every member stays in the reflection */
    int has = 0;
    for (int i = 0; i < nexpects; i++) if (strcmp(expects[i].file, file) == 0) has = 1;
    if (has && !failed) {
      ID3DBlob *full = compile(src, len, file, entry, profile, 1 << 2, &msg, &failed);
      free(msg);
      if (full && !failed) {
        collectLeaves(full->v->GetBufferPointer(full), full->v->GetBufferSize(full));
        for (int i = 0; i < nexpects; i++) {
          if (strcmp(expects[i].file, file) != 0) continue;
          int found = 0;
          for (int k = 0; k < nleaves; k++) {
            /* reflection paths may start with the variable name of a ConstantBuffer<T>: compare the tail */
            const char *lp = leaves[k].path;
            size_t el = strlen(expects[i].path), ll = strlen(lp);
            int match = ll >= el && strcmp(lp + ll - el, expects[i].path) == 0 && (ll == el || lp[ll - el - 1] == '.');
            if (!match) continue;
            found = 1;
            if (leaves[k].offset == expects[i].offset) layoutOk++;
            else { printf("LAYOUT-MISMATCH %s %s expected %u got %u\n", file, expects[i].path, expects[i].offset, leaves[k].offset); layoutBad++; }
            break;
          }
          if (!found) { if (verbose) printf("LAYOUT-ABSENT %s %s\n", file, expects[i].path); layoutMissing++; }
        }
      }
      if (full) full->v->Release(full);
    }
    free(src);
  }
  printf("SUMMARY shaders=%d ok=%d warned=%d (truncation=%d) failed=%d | layout: ok=%d mismatch=%d absent=%d | controls=%s\n",
         total, ok, warned, truncs, failed_n, layoutOk, layoutBad, layoutMissing, controlsOk ? "ok" : "BROKEN");
  return (failed_n == 0 && truncs == 0 && layoutBad == 0 && controlsOk) ? 0 : 1;
}
