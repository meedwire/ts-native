// Android: the JobScheduler of the system, which keeps what is asked through a restart of the phone. WorkManager is made over it, and brings a
// database and 2 MB before anything is cut.
//
// The class of the service is written by the compiler (`android:extends`), and the manifest has it by what `registration.ts` asks.
import { context } from "android:context";
import { JobInfo, JobInfo_Builder, JobScheduler } from "android:android.app.job";
import { ComponentName } from "android:android.content";
import { ConnectivityManager } from "android:android.net";
import { JobServiceCalls, JobServiceOfProgram } from "android:extends/android.app.job.JobService";
import { Date } from "native:date";
import type { Engine } from "./engine.ts";
import { beginLater, runDue, systemOf, TURN, type Phone } from "./host-phone.ts";
import { present } from "./present.ts";
import type { System } from "./system.ts";
import { needTurns } from "./tick.ts";

export { leastInterval } from "./host-phone.ts";

const SERVICE = "dev.nativets.extended.JobServiceOfProgram";
/** Of the app there may be other jobs, each with its number: these are far from the ones that a person would choose. */
const FIRST = 0x6e62_0000;

// The numbers of the jobs that are running. To ask again for one of these ends it: there are two numbers, and what is asked goes to the free one.
let running: number[] = [];

function ask(at: number | undefined): void {
  const jobs = present(context.getSystemService(JobScheduler), "JobScheduler");
  let left = at;
  for (const id of [FIRST, FIRST + 1]) {
    if (running.includes(id)) continue;
    if (left === undefined) jobs.cancel(id);
    else {
      const job = new JobInfo_Builder(id, new ComponentName(context, SERVICE));
      job.setMinimumLatency(Math.max(0, left - Date.now()));
      job.setPersisted(true);
      job.setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY);
      jobs.schedule(present(job.build(), "JobInfo"));
    }
    left = undefined;
  }
}
const phone: Phone = { ask, isOnline: (): boolean => present(context.getSystemService(ConnectivityManager), "ConnectivityManager").getActiveNetwork() !== null };
export function openSystem(): System { return systemOf(phone); }

function ended(id: number): void {
  running = running.filter((one) => one !== id);
  if (running.length === 0) needTurns("queue", undefined);
}

export function begin(engine: Engine): void {
  beginLater(engine);
  JobServiceOfProgram.answer(JobServiceCalls.implement({
    onStartJob: (service, job): boolean => {
      if (job === null) return false;
      const id = job.getJobId();
      running.push(id);
      // The Activity gives the program its turns, and a job may run without one.
      needTurns("queue", TURN);
      void runDue(engine, phone).then((): void => {
        if (!running.includes(id)) return;
        ended(id);
        service.jobFinished(job, false);
      });
      return true;
    },
    // What was running is already written with its next try, so Android does not have to bring this one back.
    onStopJob: (_service, job): boolean => {
      engine.stop();
      if (job !== null) ended(job.getJobId());
      return false;
    },
  }));
}
