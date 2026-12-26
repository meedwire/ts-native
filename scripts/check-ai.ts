import { spawnSync } from "child_process";
import { resolve } from "path";
import { heldBy, size, sum } from "./cache.ts";

type AiMode = "warning" | "strict";

interface StepResult {
  ok: boolean;
  command: string;
  status: number;
  output: string;
}

const ROOT = resolve(import.meta.dir, "..");
/** What the proofs made by hand in one checkout may take before someone looks at them. */
const HELD_LIMIT = 2e9;

function run(command: string, args: string[]): StepResult {
  const proc = spawnSync(command, args, {
    cwd: ROOT,
    encoding: "utf8",
  });
  return {
    ok: (proc.status ?? -1) === 0,
    command: `${command} ${args.join(" ")}`.trim(),
    status: proc.status ?? -1,
    output: `${proc.stdout ?? ""}${proc.stderr ?? ""}`.trim(),
  };
}

function parseMode(): AiMode {
  const modeArg = process.argv.find((arg) => arg.startsWith("--mode="));
  if (!modeArg) return "strict";
  const mode = modeArg.split("=")[1];
  if (mode === "warning" || mode === "strict") return mode;
  console.error(`[check-ai] Modo inválido: ${String(mode)} (use warning|strict)`);
  process.exit(1);
}

function main(): void {
  const mode = parseMode();
  const steps = [
    {
      name: "architecture",
      args: ["run", "scripts/check-architecture.ts"],
    },
    {
      name: "structure",
      args: ["run", "scripts/check-structure.ts"],
    },
    {
      name: "guardrails",
      args: ["run", "scripts/check-guardrails.ts"],
    },
  ];

  const failures: string[] = [];
  const held = sum(heldBy(ROOT));
  if (held > HELD_LIMIT) console.warn(`[check-ai] AVISO: .cache e artifacts deste checkout têm ${size(held)}. \`bun run cache\` mostra o que é e \`bun run cache clean <pasta>\` tira.`);

  console.log(`[check-ai] Executando em modo "${mode}"...`);
  for (const step of steps) {
    const result = run("bun", step.args);
    if (result.ok) {
      console.log(`- ${step.name}: OK`);
      continue;
    }
    failures.push(
      `[${step.name}] comando: ${result.command}`,
      `[${step.name}] status: ${result.status}`,
      `[${step.name}] saída:\n${result.output}`,
    );
  }

  if (failures.length === 0) {
    console.log("[check-ai] SUCESSO: nenhuma violação encontrada");
    return;
  }

  if (mode === "warning") {
    console.warn("[check-ai] WARNING: violações detectadas (não bloqueante neste modo)");
    for (const failure of failures) {
      if (failure.length > 0) console.warn(`- ${failure}`);
    }
    return;
  }

  console.error("[check-ai] FALHA: violações detectadas (modo bloqueante)");
  for (const failure of failures) {
    if (failure.length > 0) console.error(`- ${failure}`);
  }
  process.exit(1);
}

main();
