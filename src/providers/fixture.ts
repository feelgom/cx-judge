// Fixture file shape used by ReplayProvider/RecordingProvider. One file per
// LLMRequest.fixtureKey. Kept separate from judge/golden types (amendment
// A3): a fixture is "what the model actually said," a golden label is
// "what a human decided the right verdict is." Never the same file.
export type Fixture = {
  fixtureKey: string;
  sampleIndex: number;
  requestHash: string;
  model: string;
  recordedAt: string; // ISO 8601
  content: string; // raw provider output, unparsed (may be code-fenced)
};
