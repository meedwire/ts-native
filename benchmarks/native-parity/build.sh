#!/bin/bash
# Release APKs of the same list in three engines. Output in .cache/native-parity/apk.
set -euo pipefail
cd "$(dirname "$0")/../.."
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Library/Android/sdk}" ANDROID_SDK_ROOT="${ANDROID_HOME:-$HOME/Library/Android/sdk}"
export JAVA_HOME="${JAVA_HOME:-$(/usr/libexec/java_home -v 17)}"
export NTSC_CPU_LOCK_MAX=900
src=benchmarks/native-parity
out="$PWD/.cache/native-parity"
mkdir -p "$out/apk"
if [[ ${1:-all} != ts ]]; then
  gradle=$(ls -d "$HOME"/.gradle/wrapper/dists/gradle-8.14.3-bin/*/gradle-8.14.3/bin/gradle)
  zsh .cache/coord/cpu-lock.sh parity-native -- "$gradle" -p "$src" --project-cache-dir "$out/gradle" \
    -Dorg.gradle.problems.report=false --max-workers=3 --console=plain :compose:assembleRelease :views:assembleRelease
  for m in compose views; do cp "$out/build/$m/outputs/apk/release/$m-release.apk" "$out/apk/$m.apk"; done
fi
if [[ ${1:-all} != native ]]; then
  bun run scripts/run-example.ts --example="../$src/ts" --entry=app.tsx --platform=android --release --no-launch \
    --id=dev.nativets.parity.ts --name="Parity ts" --out="$out/ts"
  cp "$(find "$out/ts" -name '*.apk' | head -1)" "$out/apk/ts.apk"
fi
shasum -a 256 "$out"/apk/*.apk
