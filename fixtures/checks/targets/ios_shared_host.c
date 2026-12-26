#include <dlfcn.h>
#include <stdio.h>

int main(int argc, char **argv) {
  if (argc != 2) return 1;
  void *library = dlopen(argv[1], RTLD_NOW);
  if (!library) { puts(dlerror()); return 2; }
  int (*initialize)(void) = dlsym(library, "main");
  int (*probe)(int) = dlsym(library, "ntsc_ios_probe");
  double (*mixed)(int, double) = dlsym(library, "ntsc_ios_mixed");
  float (*single)(float) = dlsym(library, "ntsc_ios_float");
  if (!initialize || !probe || !mixed || !single) return 3;
  initialize();
  if (probe(35) != 42 || probe(-42) != -35) return 4;
  if (mixed(35, 0.25) != 35.25 || mixed(-42, -0.25) != -42.25) return 5;
  if (single(-1.25f) != -0.75f) return 6;
  puts("IOS_SIMULATOR_C_ABI_OK");
  dlclose(library);
  return 0;
}
