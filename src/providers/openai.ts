import type { LLMProvider, LLMRequest, LLMResult } from "./types.ts";
import { requestHash } from "./canonical.ts";

const OPENAI_CHAT_COMPLETIONS_URL = "https://api.openai.com/v1/chat/completions";

/** Real OpenAI provider. Node's built-in fetch, no SDK (D9). See src/config.ts
 * for the verified request shape and the gpt-5-mini quirks (no temperature,
 * max_completion_tokens >= 2000). */
export class OpenAIProvider implements LLMProvider {
  #apiKey: string;

  constructor(apiKey: string) {
    if (!apiKey) throw new Error("OpenAIProvider requires a non-empty API key");
    this.#apiKey = apiKey;
  }

  async complete(req: LLMRequest): Promise<LLMResult> {
    const body: Record<string, unknown> = {
      model: req.model,
      messages: [{ role: "system", content: req.system }, ...req.messages],
      max_completion_tokens: req.maxTokens,
    };

    // gpt-5-mini rejects `temperature` outright; only send it for models that accept it.
    if (req.temperature !== undefined && !req.model.startsWith("gpt-5")) {
      body.temperature = req.temperature;
    }

    if (req.responseFormat) {
      body.response_format = {
        type: "json_schema",
        json_schema: {
          name: req.responseFormat.name,
          strict: true,
          schema: req.responseFormat.schema,
        },
      };
    }

    const res = await fetch(OPENAI_CHAT_COMPLETIONS_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${this.#apiKey}`,
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`OpenAI request failed (${res.status} ${res.statusText}): ${errText}`);
    }

    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string }; finish_reason?: string }>;
      usage?: { completion_tokens?: number; completion_tokens_details?: { reasoning_tokens?: number } };
    };
    const choice = json.choices?.[0];
    const content = choice?.message?.content;
    if (typeof content !== "string") {
      throw new Error(`OpenAI response missing choices[0].message.content: ${JSON.stringify(json)}`);
    }

    // Reasoning models can burn the whole completion budget on reasoning and
    // return an empty string with finish_reason "length". Downstream that looks
    // like a malformed verdict, which sends you hunting through the parser for
    // a bug that lives in the token budget. Name it here instead.
    if (content.trim() === "") {
      const reasoning = json.usage?.completion_tokens_details?.reasoning_tokens;
      throw new Error(
        `OpenAI returned empty content for ${req.model} (finish_reason=${choice?.finish_reason ?? "unknown"}, ` +
          `completion_tokens=${json.usage?.completion_tokens ?? "?"}, reasoning_tokens=${reasoning ?? "?"}). ` +
          `maxTokens was ${req.maxTokens}; raise it so the model has budget left for the answer.`,
      );
    }

    return { content, requestHash: requestHash(req), model: req.model };
  }
}
