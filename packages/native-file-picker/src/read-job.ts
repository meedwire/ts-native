// What a reading is while a thread makes it: a place in memory that is not of the heap, so the thread and the program never share a value.
export const JOB = 128;
/** 0 while it runs, and written last. */
export const JOB_STATE = 0, JOB_LENGTH = 8, JOB_BUFFER = 16, JOB_MOST = 24, JOB_THREAD = 32;
/** How many bytes to begin with: one more than the file has, when it is known, so that its end is seen without asking for more memory. */
export const JOB_ROOM = 40;
/** What is read: a path, or a document of Android and how to open it. */
export const JOB_SOURCE = 48;
export const JOB_DOCUMENT = 56, JOB_MODE = 64, JOB_OPEN = 72, JOB_FD = 80, JOB_CHECK = 88, JOB_CLOSE = 96, JOB_CELL = 104, JOB_ARGS = 112;

export const RUNNING = 0, READ = 1, OVER = 2, UNREADABLE = 3;
/** The most that is asked of the system at a time. */
export const CHUNK = 1 << 22;
export const LEAST_ROOM = 1 << 16;
