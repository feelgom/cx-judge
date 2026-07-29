import type { LLMProvider, LLMRequest, LLMResult } from "./types.ts";
import { requestHash } from "./canonical.ts";

/** Unit-test double. Returns a fixed string, or the result of a function of
 * the request, with no I/O. */
export class StubProvider implements LLMProvider {
  #resolve: (req: LLMRequest) => string;

  constructor(responses: string | ((req: LLMRequest) => string)) {
    this.#resolve = typeof responses === "function" ? responses : () => responses;
  }

  async complete(req: LLMRequest): Promise<LLMResult> {
    return { content: this.#resolve(req), requestHash: requestHash(req), model: req.model };
  }
}
