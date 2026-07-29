import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { LLMProvider, LLMRequest, LLMResult } from "./types.ts";
import type { Fixture } from "./fixture.ts";

/** Wraps a real provider: calls it, then persists the result as a fixture so
 * ReplayProvider can reproduce it later without another live call. */
export class RecordingProvider implements LLMProvider {
  #inner: LLMProvider;
  #fixtureDir: string;

  constructor(inner: LLMProvider, fixtureDir: string) {
    this.#inner = inner;
    this.#fixtureDir = fixtureDir;
  }

  async complete(req: LLMRequest): Promise<LLMResult> {
    if (!req.fixtureKey) throw new Error("RecordingProvider requires req.fixtureKey");
    const result = await this.#inner.complete(req);

    const fixture: Fixture = {
      fixtureKey: req.fixtureKey,
      sampleIndex: req.sampleIndex,
      requestHash: result.requestHash,
      model: result.model,
      recordedAt: new Date().toISOString(),
      content: result.content,
    };

    const path = join(this.#fixtureDir, `${req.fixtureKey}.json`);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, JSON.stringify(fixture, null, 2) + "\n", "utf8");

    return result;
  }
}
