import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { LLMRequest } from "../src/providers/types.ts";
import { requestHash } from "../src/providers/canonical.ts";
import { StubProvider } from "../src/providers/stub.ts";
import { RecordingProvider } from "../src/providers/record.ts";
import { ReplayProvider } from "../src/providers/replay.ts";
import { OpenAIProvider } from "../src/providers/openai.ts";

function req(overrides: Partial<LLMRequest> = {}): LLMRequest {
  return {
    provider: "openai",
    model: "gpt-5-mini",
    system: "system prompt",
    messages: [{ role: "user", content: "hello" }],
    maxTokens: 2000,
    sampleIndex: 0,
    fixtureKey: "baseline/TC-001",
    ...overrides,
  };
}

test("StubProvider returns a fixed string and a correct hash", async () => {
  const stub = new StubProvider("stub content");
  const r = req();
  const result = await stub.complete(r);
  assert.equal(result.content, "stub content");
  assert.equal(result.requestHash, requestHash(r));
});

test("record then replay round-trips the exact content", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cx-judge-fixtures-"));
  try {
    const stub = new StubProvider("recorded content");
    const recorder = new RecordingProvider(stub, dir);
    const r = req();

    const recorded = await recorder.complete(r);
    assert.equal(recorded.content, "recorded content");

    const raw = await readFile(join(dir, "baseline/TC-001.json"), "utf8");
    const fixture = JSON.parse(raw);
    assert.equal(fixture.content, "recorded content");
    assert.equal(fixture.requestHash, requestHash(r));

    const replayer = new ReplayProvider(dir);
    const replayed = await replayer.complete(r);
    assert.equal(replayed.content, "recorded content");
    assert.equal(replayed.requestHash, requestHash(r));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("replay throws a clear error when the fixture file is missing", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cx-judge-fixtures-"));
  try {
    const replayer = new ReplayProvider(dir);
    await assert.rejects(() => replayer.complete(req()), /fixture missing/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("replay throws on requestHash mismatch when the prompt changed since recording", async () => {
  const dir = await mkdtemp(join(tmpdir(), "cx-judge-fixtures-"));
  try {
    const stub = new StubProvider("original content");
    const recorder = new RecordingProvider(stub, dir);
    await recorder.complete(req({ system: "original system prompt" }));

    const replayer = new ReplayProvider(dir);
    await assert.rejects(
      () => replayer.complete(req({ system: "a different system prompt now" })),
      /requestHash mismatch/,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("canonical request hash is stable under key order and excludes fixtureKey", () => {
  const a = req({ fixtureKey: "baseline/TC-001" });
  const b = req({ fixtureKey: "regressed/TC-001" });
  assert.equal(requestHash(a), requestHash(b));
});

test("canonical request hash changes when the model changes", () => {
  const a = req({ model: "gpt-5-mini" });
  const b = req({ model: "gpt-4.1-mini" });
  assert.notEqual(requestHash(a), requestHash(b));
});

// --- OpenAIProvider: request construction and error path, no real network call ---

test("OpenAIProvider omits temperature for gpt-5 models and sends the strict json_schema envelope", async () => {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), init });
    return new Response(JSON.stringify({ choices: [{ message: { content: '{"ok":true}' } }] }), { status: 200 });
  }) as typeof fetch;

  try {
    const provider = new OpenAIProvider("test-not-a-real-key");
    await provider.complete(
      req({
        model: "gpt-5-mini",
        temperature: 0.5,
        responseFormat: { name: "verdict", schema: { type: "object", properties: {}, required: [], additionalProperties: false } },
      }),
    );
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(calls.length, 1);
  const body = JSON.parse(String(calls[0].init.body));
  assert.equal(body.model, "gpt-5-mini");
  assert.equal("temperature" in body, false);
  assert.equal(body.response_format.type, "json_schema");
  assert.equal(body.response_format.json_schema.strict, true);
  assert.equal(body.response_format.json_schema.name, "verdict");
});

test("OpenAIProvider sends temperature for non-gpt-5 models", async () => {
  const calls: Array<{ init: RequestInit }> = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    calls.push({ init });
    return new Response(JSON.stringify({ choices: [{ message: { content: "ok" } }] }), { status: 200 });
  }) as typeof fetch;

  try {
    const provider = new OpenAIProvider("test-not-a-real-key");
    await provider.complete(req({ model: "gpt-4.1-mini", temperature: 0.4 }));
  } finally {
    globalThis.fetch = originalFetch;
  }

  const body = JSON.parse(String(calls[0].init.body));
  assert.equal(body.temperature, 0.4);
});

test("OpenAIProvider throws on a non-ok response without leaking the Authorization header into the error", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => new Response("rate limited", { status: 429, statusText: "Too Many Requests" })) as typeof fetch;

  try {
    const provider = new OpenAIProvider("test-not-a-real-key");
    await assert.rejects(() => provider.complete(req()), (err: Error) => {
      assert.match(err.message, /429/);
      assert.doesNotMatch(err.message, /test-not-a-real-key/);
      return true;
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});
