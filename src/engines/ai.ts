/**
 * AI engine — unified streaming client for local and cloud providers.
 *
 *  • Ollama            → native /api/chat streaming (supports images)
 *  • LM Studio         → OpenAI-compatible /v1/chat/completions (SSE)
 *  • llama.cpp server  → OpenAI-compatible /v1/chat/completions (SSE)
 *  • Anthropic/OpenAI  → optional cloud fallback, only when enabled
 */
import type { ChatMessage, ModelInfo, Settings } from "@/types";
import { toolSchemas } from "./tools";

export interface StreamHandle {
  abort: () => void;
}

type OnToken = (token: string) => void;
type OnDone = (fullText: string) => void;
type OnError = (message: string) => void;

function baseUrl(s: Settings): string {
  switch (s.provider) {
    case "lmstudio": return s.lmstudioUrl;
    case "llamacpp": return s.llamacppUrl;
    default: return s.ollamaUrl;
  }
}

/** Ping the active local provider. */
export async function checkProvider(s: Settings): Promise<boolean> {
  try {
    const url =
      s.provider === "ollama" ? `${s.ollamaUrl}/api/tags` : `${baseUrl(s)}/v1/models`;
    const res = await fetch(url, { signal: AbortSignal.timeout(3000) });
    return res.ok;
  } catch {
    return false;
  }
}

/** List models available on the active local provider. */
export async function listModels(s: Settings): Promise<ModelInfo[]> {
  try {
    if (s.provider === "ollama") {
      const res = await fetch(`${s.ollamaUrl}/api/tags`, { signal: AbortSignal.timeout(4000) });
      const data = await res.json();
      return (data.models ?? []).map((m: { name: string; size?: number; details?: { family?: string } }) => ({
        name: m.name,
        provider: "ollama" as const,
        size: m.size,
        family: m.details?.family,
        vision: /llava|vision|vl|moondream|bakllava|minicpm/i.test(m.name),
      }));
    }
    const res = await fetch(`${baseUrl(s)}/v1/models`, { signal: AbortSignal.timeout(4000) });
    const data = await res.json();
    return (data.data ?? []).map((m: { id: string }) => ({
      name: m.id,
      provider: s.provider,
      vision: /llava|vision|vl|moondream|minicpm/i.test(m.id),
    }));
  } catch {
    return [];
  }
}

/**
 * Warm up the model at app launch: loads the weights into memory AND
 * pre-computes the system-prompt KV cache, so the FIRST question answers as
 * fast as later ones (otherwise it pays a 5–30 s cold load + prompt eval).
 * Best-effort and fire-and-forget — errors are ignored.
 */
export async function warmUpModel(
  s: Settings,
  systemPrompt: string,
  withTools = false,
): Promise<void> {
  try {
    if (s.provider === "ollama") {
      // withTools must mirror how real requests are made: Ollama templates
      // tool schemas INTO the prompt, so a warmup without them caches a
      // prefix that agent-mode requests can never reuse.
      await fetch(`${s.ollamaUrl}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: s.model,
          stream: false,
          keep_alive: "30m",
          options: { num_predict: 1, num_ctx: OLLAMA_NUM_CTX },
          ...(withTools ? { tools: toolSchemas() } : {}),
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: "Hi" },
          ],
        }),
      });
    } else {
      await fetch(`${baseUrl(s)}/v1/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: s.model,
          stream: false,
          max_tokens: 1,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: "Hi" },
          ],
        }),
      });
    }
  } catch {
    /* warmup is best-effort */
  }
}

/**
 * Context window for ALL Ollama calls. The 4096 default is far too small for
 * JARVIS prompts (persona + memory + skills catalog + tool schemas + history
 * + image tokens) — overflowing it breaks the prefix cache and forces a full
 * prompt re-eval every turn, which reads as "always slow". Must be the SAME
 * value on every call: a num_ctx change makes Ollama reload the model.
 */
export const OLLAMA_NUM_CTX = 16384;

/**
 * Reasoning models "think" silently before answering — that reads as a long
 * frozen delay. Disable it where Ollama supports the flag.
 */
export const thinkingOff = (model: string) =>
  /qwen3|deepseek-r1/i.test(model) ? { think: false } : {};

/** Strip data-URL prefix — Ollama wants raw base64. */
const rawB64 = (dataUrl: string) => dataUrl.replace(/^data:image\/\w+;base64,/, "");

/**
 * Stream a chat completion. Returns a handle whose abort() cancels generation.
 */
export function streamChat(
  s: Settings,
  messages: ChatMessage[],
  systemPrompt: string,
  opts: { model?: string; useCloud?: boolean },
  onToken: OnToken,
  onDone: OnDone,
  onError: OnError,
): StreamHandle {
  const controller = new AbortController();
  const model = opts.model || s.model;

  (async () => {
    let full = "";
    try {
      if (opts.useCloud && s.cloudEnabled && s.anthropicKey) {
        await streamAnthropic(s, messages, systemPrompt, controller, (t) => { full += t; onToken(t); });
      } else if (s.provider === "ollama") {
        await streamOllama(s, model, messages, systemPrompt, controller, (t) => { full += t; onToken(t); });
      } else {
        await streamOpenAICompat(baseUrl(s), model, s, messages, systemPrompt, controller, (t) => { full += t; onToken(t); });
      }
      onDone(full);
    } catch (e) {
      if ((e as Error).name === "AbortError") onDone(full);
      else onError((e as Error).message || "Generation failed");
    }
  })();

  return { abort: () => controller.abort() };
}

async function streamOllama(
  s: Settings,
  model: string,
  messages: ChatMessage[],
  systemPrompt: string,
  controller: AbortController,
  emit: OnToken,
) {
  const payload = {
    model,
    stream: true,
    // keep the model resident in memory so replies never pay a cold-load
    keep_alive: "30m",
    ...thinkingOff(model),
    options: { temperature: s.temperature, num_ctx: OLLAMA_NUM_CTX },
    messages: [
      { role: "system", content: systemPrompt },
      ...messages.map((m) => ({
        role: m.role,
        content: m.content,
        ...(m.images?.length ? { images: m.images.map(rawB64) } : {}),
      })),
    ],
  };
  const res = await fetch(`${s.ollamaUrl}/api/chat`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: controller.signal,
  });
  if (!res.ok || !res.body) throw new Error(`Ollama error ${res.status} — is the model pulled?`);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      try {
        const json = JSON.parse(line);
        if (json.message?.content) emit(json.message.content);
        if (json.error) throw new Error(json.error);
      } catch (e) {
        if ((e as Error).message && !(e instanceof SyntaxError)) throw e;
      }
    }
  }
}

async function streamOpenAICompat(
  url: string,
  model: string,
  s: Settings,
  messages: ChatMessage[],
  systemPrompt: string,
  controller: AbortController,
  emit: OnToken,
) {
  const res = await fetch(`${url}/v1/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      stream: true,
      temperature: s.temperature,
      messages: [
        { role: "system", content: systemPrompt },
        ...messages.map((m) => ({ role: m.role, content: m.content })),
      ],
    }),
    signal: controller.signal,
  });
  if (!res.ok || !res.body) throw new Error(`Provider error ${res.status}`);
  await readSSE(res.body, controller, (data) => {
    const delta = data.choices?.[0]?.delta?.content;
    if (delta) emit(delta);
  });
}

async function streamAnthropic(
  s: Settings,
  messages: ChatMessage[],
  systemPrompt: string,
  controller: AbortController,
  emit: OnToken,
) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": s.anthropicKey,
      "anthropic-version": "2023-06-01",
      "anthropic-dangerous-direct-browser-access": "true",
    },
    body: JSON.stringify({
      model: s.cloudModel,
      max_tokens: 4096,
      stream: true,
      system: systemPrompt,
      messages: messages.map((m) => ({ role: m.role === "system" ? "user" : m.role, content: m.content })),
    }),
    signal: controller.signal,
  });
  if (!res.ok || !res.body) throw new Error(`Anthropic error ${res.status}`);
  await readSSE(res.body, controller, (data) => {
    if (data.type === "content_block_delta" && data.delta?.text) emit(data.delta.text);
  });
}

/** Minimal SSE reader shared by OpenAI-compatible + Anthropic streams. */
async function readSSE(
  body: ReadableStream<Uint8Array>,
  _controller: AbortController,
  onData: (data: Record<string, any>) => void,
) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const line of lines) {
      const t = line.trim();
      if (!t.startsWith("data:")) continue;
      const payload = t.slice(5).trim();
      if (payload === "[DONE]") return;
      try {
        onData(JSON.parse(payload));
      } catch {
        /* partial frame */
      }
    }
  }
}
