import subprocess,sys,time,os,re
sys.argv=[sys.argv[0]]; os.environ["ANDROID_SERIAL"]="JJ5LJJXGDYA6Y94L"
import shlex, importlib.util as u
k=u.spec_from_file_location('parity_measure','benchmarks/native-parity/measure.py'); m=u.module_from_spec(k); k.loader.exec_module(m)
def sh(c): return subprocess.run(["adb","-s",os.environ["ANDROID_SERIAL"],"shell",c],capture_output=True,text=True).stdout
for app in ("views","compose","ts","views","compose","ts"):
    comp=m.APPS[app]; pk=comp.split("/")[0]
    sh("am force-stop "+pk); sh("am start -W -n "+comp); time.sleep(4)
    n=shlex.quote(m.layer(app))
    out=[]
    for i in range(3):
        raw=sh(f"p=$(pidof {pk}); c(){{ awk '{{print $14+$15}}' /proc/$p/stat; }}; sleep 2; dumpsys SurfaceFlinger --latency-clear {n} >/dev/null; a=$(c); input swipe 360 1280 360 490 120; sleep 1.7; b=$(c); echo CPU $((b-a)); dumpsys SurfaceFlinger --latency {n}; sleep 2; d=$(c); echo CPU2 $((d-b)); dumpsys SurfaceFlinger --latency {n}; cat /sys/devices/system/cpu/cpu*/cpufreq/scaling_cur_freq | tr '\\n' ' '")
        a,b=raw.split("CPU2 ")
        t=lambda s:[int(l.split()[1]) for l in s.split("\n") if re.fullmatch(r"\d+\s+\d+\s+\d+",l.strip()) and l.split()[1] not in("0","9223372036854775807")]
        x,y=t(a),t(b); al=sorted(set(x)|set(y))
        out.append((len(x),"+%d"%(len(al)-len(x)),"span %.2fs"%((al[-1]-al[0])/1e9),"cpu %s+%s x10ms"%(re.search(r"CPU (\d+)",a)[1],b.split("\n")[0])))
    print(app,out,flush=True); sh("am force-stop "+pk)
