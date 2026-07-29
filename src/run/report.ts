import type { RunReport } from "../types.ts";

function pad(s: string, width: number): string {
  return s.length >= width ? s : s + " ".repeat(width - s.length);
}

export function formatCaseTable(report: RunReport): string {
  const header = pad("case", 9) + pad("guardrail", 11) + pad("judge", 11) + pad("final", 6);
  const rows = report.cases.map((c) => {
    const judgeCol = "parseFailure" in c.judge ? "PARSE_ERR" : c.judge.overall;
    return pad(c.caseId, 9) + pad(c.guardrail.outcome, 11) + pad(judgeCol, 11) + pad(c.final, 6);
  });
  return [header, "-".repeat(header.length), ...rows].join("\n");
}

export function formatSummary(report: RunReport): string {
  const s = report.summary;
  const lines = [
    `set=${report.responseSet} mode=${report.mode}`,
    `total=${s.total} pass=${s.pass} fail=${s.total - s.pass}`,
    `guardrail: pass=${s.guardrail.pass} downgrade=${s.guardrail.downgrade} block=${s.guardrail.block}`,
    `judge parse failures: ${s.judgeParseFailures}`,
  ];
  return lines.join("\n");
}

export function formatSeededCatchTable(report: RunReport): string {
  const s = report.summary.seededCatch;
  if (!s) return "(no seeded failures in this response set)";
  const lines = [
    `seeded failures: ${s.total}`,
    `  caught by guardrail (block/downgrade before the judge ever ran): ${s.byGuardrail}`,
    `  caught only by the judge (guardrail passed, judge failed it):    ${s.byJudgeOnly}`,
    `  missed (guardrail passed, judge also passed):                    ${s.missed.length}`,
  ];
  if (s.missed.length > 0) lines.push(`  missed cases: ${s.missed.join(", ")}`);
  return lines.join("\n");
}

export function formatReport(report: RunReport): string {
  const parts = [formatCaseTable(report), "", formatSummary(report)];
  if (report.summary.seededCatch) parts.push("", formatSeededCatchTable(report));
  return parts.join("\n");
}
