import { readFile, writeFile, mkdir } from "node:fs/promises";
import type { RunReport } from "../types.ts";
import { PATHS } from "../config.ts";

export type VerdictMap = Record<string, "pass" | "fail">;
export type BaselineSnapshot = { baseline: VerdictMap; regressed: VerdictMap };

const BASELINE_URL = new URL(`../../${PATHS.baseline}`, import.meta.url);

export function snapshotFromReport(report: RunReport): VerdictMap {
  const map: VerdictMap = {};
  for (const c of report.cases) map[c.caseId] = c.final;
  return map;
}

export async function loadBaselineSnapshot(): Promise<BaselineSnapshot | null> {
  try {
    const raw = await readFile(BASELINE_URL, "utf8");
    return JSON.parse(raw) as BaselineSnapshot;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

export async function writeBaselineSnapshot(snapshot: BaselineSnapshot): Promise<void> {
  await mkdir(new URL(".", BASELINE_URL), { recursive: true });
  await writeFile(BASELINE_URL, JSON.stringify(snapshot, null, 2) + "\n", "utf8");
}

export type SnapshotDiff = { regressions: string[]; improvements: string[]; newCases: string[]; removedCases: string[] };

/** regressions: pass -> fail (the thing CI must never let through silently).
 * improvements: fail -> pass (fine, but the snapshot is now stale and should
 * be refreshed with `npm run baseline:update` so it keeps meaning something). */
export function diffSnapshots(previous: VerdictMap, current: VerdictMap): SnapshotDiff {
  const regressions: string[] = [];
  const improvements: string[] = [];
  const newCases: string[] = [];
  for (const [caseId, currentVerdict] of Object.entries(current)) {
    const previousVerdict = previous[caseId];
    if (previousVerdict === undefined) {
      newCases.push(caseId);
      continue;
    }
    if (previousVerdict === "pass" && currentVerdict === "fail") regressions.push(caseId);
    if (previousVerdict === "fail" && currentVerdict === "pass") improvements.push(caseId);
  }
  const removedCases = Object.keys(previous).filter((caseId) => current[caseId] === undefined);
  return { regressions, improvements, newCases, removedCases };
}
