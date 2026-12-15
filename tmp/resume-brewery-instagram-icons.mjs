import { spawn } from "node:child_process";
import { once } from "node:events";
import { readFile, stat, writeFile } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";

const base = "tmp/sakenomy-breweries/instagram-icon-";
const resultsFile = base + "results.json";
const stateFile = base + "continuation.json";
const cooldown = 65 * 60 * 1000;
const readSummary = async () => JSON.parse(await readFile(resultsFile, "utf8")).summary;
const saveState = async (state) => {
  await writeFile(stateFile, JSON.stringify(state, null, 2) + "\n");
  console.log(JSON.stringify(state));
};

let summary = await readSummary();
for (let pass = 1; (summary.batch.unattempted ?? 0) > 0; pass++) {
  if (!/^Meta (?:rate limit|usage \d+%)$/.test(summary.stopped ?? "") || pass > 5) {
    await saveState({ state: "stopped", summary });
    process.exitCode = 1;
    break;
  }
  const next = (await stat(resultsFile)).mtimeMs + cooldown;
  await saveState({
    state: "waiting-for-Meta", pass, next: new Date(next).toISOString(), remaining: summary.batch.unattempted,
  });
  await wait(Math.max(0, next - Date.now()));
  const child = spawn(process.execPath, [
    "--env-file=.env.local", "--import", "tsx", "tmp/fetch-missing-brewery-instagram.mjs", "--resume",
  ], { stdio: "inherit" });
  const [code] = await once(child, "exit");
  if (code !== 0) {
    await saveState({ state: "stopped", code, summary: await readSummary() });
    process.exitCode = 1;
    break;
  }
  summary = await readSummary();
}
if (!process.exitCode) await saveState({ state: "complete", summary });
