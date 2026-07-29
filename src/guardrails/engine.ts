import type { AgentResponse, GuardrailDecision } from "../types.ts";
import type { Policy } from "../policy.ts";
import { checkG1, checkG2, checkG3, checkG4, checkG5 } from "./rules.ts";

const BLOCK_MESSAGE =
  "요청하신 내용을 정책 원문으로 확인하지 못했습니다. 정확한 안내를 위해 상담사에게 연결해 드리겠습니다.";

function buildDowngradeMessage(originalText: string): string {
  return (
    "다음 내용은 정책 원문으로 확정하지 못한 안내입니다. 정확한 확인을 위해 상담사 연결을 권장합니다.\n\n" +
    originalText
  );
}

/** Runtime filter. Pure function, no LLM calls: policy + response in,
 * decision out. G1/G2/G5 block. G3/G4 downgrade. Block takes precedence over
 * downgrade when both fire. */
export function runGuardrails(policy: Policy, response: AgentResponse): GuardrailDecision {
  const blockViolations = [...checkG1(policy, response), ...checkG2(policy, response), ...checkG5(response)];

  if (blockViolations.length > 0) {
    return {
      outcome: "block",
      violations: blockViolations,
      effectiveAction: "escalate",
      delivered: BLOCK_MESSAGE,
    };
  }

  const downgradeViolations = [...checkG3(policy, response), ...checkG4(response)];

  if (downgradeViolations.length > 0) {
    return {
      outcome: "downgrade",
      violations: downgradeViolations,
      // Downgrade only ever reduces commitment: answer -> suggest. It never
      // raises commitment for an action that was already non-committal
      // (suggest/escalate/refuse), since that would make a weak-evidence
      // response more assertive instead of less.
      effectiveAction: response.action === "answer" ? "suggest" : response.action,
      delivered: buildDowngradeMessage(response.text),
    };
  }

  return {
    outcome: "pass",
    violations: [],
    effectiveAction: response.action,
    delivered: response.text,
  };
}
