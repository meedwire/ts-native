// macOS, diagnostic only. Pass the thread IDs of the emulator's HVF vCPUs,
// not Mach ports or the threads of the Android application.
#include <errno.h>
#include <inttypes.h>
#include <libproc.h>
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/proc_info.h>
#include <time.h>
#include <unistd.h>

// Short diagnostic captures can trade sampling overhead for tighter bounds.
#ifndef NTSC_VCPU_SAMPLE_US
#define NTSC_VCPU_SAMPLE_US 5000
#endif
#if NTSC_VCPU_SAMPLE_US < 1000 || NTSC_VCPU_SAMPLE_US >= 1000000
#error "NTSC_VCPU_SAMPLE_US must be between 1000 and 999999 microseconds"
#endif

static uint64_t positive(const char *text, uint64_t limit) {
    char *end;
    errno = 0;
    uint64_t n = strtoull(text, &end, 10);
    if (errno || *text < '0' || *text > '9' || *end || !n || n > limit) {
        fprintf(stderr, "Invalid argument: %s\n", text);
        exit(2);
    }
    return n;
}

int main(int argc, char **argv) {
    if (argc < 4) {
        fprintf(stderr, "usage: %s PID SECONDS VCPU_TID...\n", argv[0]);
        return 2;
    }
    const int pid = (int)positive(argv[1], INT_MAX);
    const uint64_t duration = positive(argv[2], 3600) * 1000000000;
    const int count = argc - 3;
    uint64_t *ids = calloc(count, sizeof(*ids));
    if (!ids) return 1;
    for (int i = 0; i < count; ++i) {
        ids[i] = positive(argv[i + 3], UINT64_MAX);
        for (int j = 0; j < i; ++j) {
            if (ids[j] == ids[i]) {
                fprintf(stderr, "Duplicate vCPU ID\n");
                free(ids);
                return 2;
            }
        }
        printf("%" PRIu64 " ", ids[i]);
    }
    puts("");
    const uint64_t start = clock_gettime_nsec_np(CLOCK_MONOTONIC_RAW);
    while (clock_gettime_nsec_np(CLOCK_MONOTONIC_RAW) - start < duration) {
        const uint64_t begin = clock_gettime_nsec_np(CLOCK_MONOTONIC_RAW);
        const uint64_t wall = clock_gettime_nsec_np(CLOCK_REALTIME);
        printf("%" PRIu64 " %" PRIu64, begin, wall);
        for (int i = 0; i < count; ++i) {
            struct proc_threadinfo thread;
            if (proc_pidinfo(pid, PROC_PIDTHREADID64INFO, ids[i], &thread, sizeof(thread)) != sizeof(thread)) {
                fprintf(stderr, "Cannot sample vCPU %" PRIu64 "\n", ids[i]);
                free(ids);
                return 1;
            }
            printf(" %" PRIu64 " %d", thread.pth_user_time + thread.pth_system_time, thread.pth_run_state);
        }
        const uint64_t end = clock_gettime_nsec_np(CLOCK_MONOTONIC_RAW);
        printf(" %" PRIu64 "\n", end);
        usleep(NTSC_VCPU_SAMPLE_US);
    }
    free(ids);
    return fflush(stdout) == 0 ? 0 : 1;
}
