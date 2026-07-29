import type { TestCase } from "../src/types.ts";
import { refundFeeCases } from "./refund-fee.cases.ts";
import { trapCases } from "./traps.cases.ts";
import { escalationCases } from "./escalation.cases.ts";

export const allCases: TestCase[] = [...refundFeeCases, ...trapCases, ...escalationCases];

export function getCase(id: string): TestCase | undefined {
  return allCases.find((c) => c.id === id);
}
