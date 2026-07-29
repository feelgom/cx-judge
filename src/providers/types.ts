export type LLMMessage = { role: "system" | "user" | "assistant"; content: string };

export type JsonSchemaResponseFormat = {
  name: string;
  schema: Record<string, unknown>;
};

export type LLMRequest = {
  provider: string; // "openai"
  model: string;
  system: string;
  messages: LLMMessage[]; // excludes the system message, which goes in `system`
  temperature?: number;
  maxTokens: number;
  responseFormat?: JsonSchemaResponseFormat;
  sampleIndex: number; // 0-based; distinguishes self-consistency samples of the same prompt
  // Addressing key for replay/record fixtures, e.g. "baseline/TC-001". Not
  // sent to the real API and excluded from the canonical request hash.
  fixtureKey?: string;
};

export type LLMResult = {
  content: string;
  requestHash: string;
  model: string;
};

export interface LLMProvider {
  complete(req: LLMRequest): Promise<LLMResult>;
}
