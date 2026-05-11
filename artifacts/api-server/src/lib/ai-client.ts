/**
 * Centralized AI client with automatic fallback.
 *
 * Priority:
 *   1. User's own OPENROUTER_API_KEY  →  https://openrouter.ai/api/v1
 *   2. Replit-managed OpenRouter key  →  AI_INTEGRATIONS_OPENROUTER_BASE_URL
 *
 * On any 402 / quota-exceeded error the request is transparently retried on
 * the fallback provider so generation never hard-fails due to credit limits.
 */

import OpenAI from "openai";
import { logger } from "./logger";

// ── helpers ────────────────────────────────────────────────────────────────

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function getStatus(err: unknown): number | undefined {
  const s = (err as { status?: unknown })?.status;
  return typeof s === "number" ? s : undefined;
}

function getCode(err: unknown): string | undefined {
  const c = (err as { code?: unknown })?.code;
  return typeof c === "string" ? c : undefined;
}

function getMessage(err: unknown): string {
  return (err instanceof Error ? err.message : String(err)).toLowerCase();
}

export function isQuotaError(err: unknown): boolean {
  const status = getStatus(err);
  const code   = getCode(err);
  const msg    = getMessage(err);
  return (
    status === 402 ||
    code   === "insufficient_quota" ||
    code   === "insufficient_credits" ||
    msg.includes("quota") ||
    msg.includes("credits") ||
    msg.includes("can only afford")
  );
}

export function isRetryableAIError(err: unknown): boolean {
  const s = getStatus(err);
  return s === 429 || s === 500 || s === 502 || s === 503 || s === 504;
}

export function isAbortError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const name = (err as { name?: unknown }).name;
  return name === "AbortError" || getCode(err) === "ABORT_ERR";
}

// ── client factories ───────────────────────────────────────────────────────

function makePrimaryClient(): OpenAI | null {
  const apiKey =
    process.env.OPENROUTER_API_KEY ||
    process.env.OPENAI_API_KEY1 ||
    process.env.OPENAI_API_KEY ||
    process.env.AI_INTEGRATIONS_OPENAI_API_KEY;

  if (!apiKey) return null;

  const baseURL =
    process.env.AI_INTEGRATIONS_OPENAI_BASE_URL ||
    process.env.OPENROUTER_BASE_URL ||
    "https://openrouter.ai/api/v1";

  return new OpenAI({
    apiKey,
    baseURL,
    defaultHeaders: {
      "HTTP-Referer": process.env.OPENROUTER_HTTP_REFERER || "https://anki-generator.local",
      "X-Title": process.env.OPENROUTER_APP_TITLE || "Anki Card Generator",
    },
  });
}

function makeFallbackClient(): OpenAI | null {
  const apiKey = process.env.AI_INTEGRATIONS_OPENROUTER_API_KEY;
  const baseURL = process.env.AI_INTEGRATIONS_OPENROUTER_BASE_URL;
  if (!apiKey || !baseURL) return null;

  return new OpenAI({
    apiKey,
    baseURL,
    defaultHeaders: {
      "HTTP-Referer": "https://anki-generator.local",
      "X-Title": "Anki Card Generator",
    },
  });
}

// ── public API ─────────────────────────────────────────────────────────────

/** Returns primary client, or fallback if no primary key is configured. */
export function getAIClient(): OpenAI {
  const client = makePrimaryClient() ?? makeFallbackClient();
  if (!client) {
    throw new Error(
      "AI generation is not configured. Set OPENROUTER_API_KEY (https://openrouter.ai/keys).",
    );
  }
  return client;
}

export type { OpenAI };

type AnyPayload = Parameters<OpenAI["chat"]["completions"]["create"]>[0];
type AnyCompletion = Awaited<ReturnType<OpenAI["chat"]["completions"]["create"]>>;
type ReqLog = { warn: (obj: unknown, msg: string) => void };

/**
 * Calls chat.completions.create with retry logic.
 * On a quota / 402 error the request is automatically retried on the
 * Replit-managed OpenRouter fallback (if available).
 */
export async function createCompletionWithFallback(
  payload: AnyPayload,
  requestLog: ReqLog,
  signal?: AbortSignal,
): Promise<AnyCompletion> {
  const primary  = makePrimaryClient();
  const fallback = makeFallbackClient();
  const delays   = [2000, 5000, 10000];

  if (!primary && !fallback) {
    throw new Error(
      "AI generation is not configured. Set OPENROUTER_API_KEY (https://openrouter.ai/keys).",
    );
  }

  async function attempt(
    client: OpenAI,
    tryN: number,
    usingFallback: boolean,
  ): Promise<AnyCompletion> {
    if (signal?.aborted) throw new Error("Cancelled");
    try {
      return await client.chat.completions.create(payload as Parameters<typeof client.chat.completions.create>[0], { signal } as Parameters<typeof client.chat.completions.create>[1]);
    } catch (err) {
      if (isAbortError(err) || signal?.aborted) throw err;

      // Quota / billing error → try fallback once
      if (isQuotaError(err)) {
        if (!usingFallback && fallback) {
          logger.warn({ err }, "Primary AI provider quota exceeded — retrying with Replit AI fallback");
          return attempt(fallback, 0, true);
        }
        throw err; // fallback also exhausted or unavailable
      }

      // Transient server errors → retry same client with backoff
      if (isRetryableAIError(err) && tryN < delays.length) {
        const delayMs = delays[tryN];
        requestLog.warn({ err, attempt: tryN + 1, delayMs }, "Retrying AI generation after transient error");
        await sleep(delayMs);
        return attempt(client, tryN + 1, usingFallback);
      }

      throw err;
    }
  }

  return attempt(primary ?? fallback!, 0, !primary);
}
