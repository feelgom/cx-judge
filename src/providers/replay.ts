import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { LLMProvider, LLMRequest, LLMResult } from "./types.ts";
import { requestHash } from "./canonical.ts";
import type { Fixture } from "./fixture.ts";

/** Deterministic replay: reads a previously recorded fixture instead of
 * calling a real model. Two failure modes, both by design (D8): a missing
 * file, and a requestHash mismatch (prompt or model config changed since the
 * fixture was recorded, so it must be re-recorded before CI can trust it). */
export class ReplayProvider implements LLMProvider {
  #fixtureDir: string;

  constructor(fixtureDir: string) {
    this.#fixtureDir = fixtureDir;
  }

  async complete(req: LLMRequest): Promise<LLMResult> {
    if (!req.fixtureKey) throw new Error("ReplayProvider requires req.fixtureKey");
    const path = join(this.#fixtureDir, `${req.fixtureKey}.json`);

    let raw: string;
    try {
      raw = await readFile(path, "utf8");
    } catch {
      throw new Error(`fixture missing: ${path}`);
    }

    const fixture = JSON.parse(raw) as Fixture;
    const hash = requestHash(req);
    if (fixture.requestHash !== hash) {
      throw new Error(
        `fixture requestHash mismatch for "${req.fixtureKey}": prompt or model config changed since recording, run record again (expected ${fixture.requestHash}, got ${hash})`,
      );
    }

    return { content: fixture.content, requestHash: hash, model: fixture.model };
  }
}
