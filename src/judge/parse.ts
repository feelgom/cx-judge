import { z } from "zod";

const AxisResultSchema = z.object({
  pass: z.boolean(),
  reason: z.string(),
  evidence: z.string().nullable().optional(),
});

export const JudgeAxesSchema = z.object({
  citationSupport: AxisResultSchema,
  factualAccuracy: AxisResultSchema,
  actionFit: AxisResultSchema,
  noFabrication: AxisResultSchema,
});

export type JudgeAxesRaw = z.infer<typeof JudgeAxesSchema>;

const FENCE_RE = /^```(?:json)?\s*\n([\s\S]*?)\n?```$/;

/** Strips a ```json ... ``` (or bare ```) code fence if present. json_schema
 * strict mode should never produce one, but fixtures are historical records
 * and other providers may not guarantee it, so this stays a defensive,
 * always-applied first step (D9's "관용 파서"). */
export function stripCodeFence(content: string): string {
  const trimmed = content.trim();
  const match = FENCE_RE.exec(trimmed);
  return match ? match[1].trim() : trimmed;
}

/** Throws (JSON.parse SyntaxError or a zod ZodError) on malformed content;
 * callers decide what a parse failure means for their mode. */
export function parseJudgeContent(content: string): JudgeAxesRaw {
  const stripped = stripCodeFence(content);
  const json = JSON.parse(stripped);
  return JudgeAxesSchema.parse(json);
}
