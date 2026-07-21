/**
 * Agent loop — gives the local model a toolbox and lets it act.
 *
 * Flow per user turn (Ollama /api/chat, STREAMING rounds):
 *   1. send conversation + tool schemas; tokens stream to the UI as they
 *      generate (no waiting for the full answer)
 *   2. if the round produces tool_calls → run each tool, append results, repeat
 *   3. a round with no tool calls IS the final answer
 *
 * Only used for the Ollama provider with a text (non-vision) turn. Everything
 * else (LM Studio, llama.cpp, vision, cloud) falls back to plain streamChat.
 */
import type { ChatMessage, Settings } from "@/types";
import { OLLAMA_NUM_CTX, thinkingOff } from "./ai";
import { TOOLS, toolSchemas } from "./tools";

type OnToken = (t: string) => void;
type OnDone = (full: string) => void;
type OnError = (m: string) => void;
type OnToolEvent = (label: string) => void;

export interface AgentHandle {
  abort: () => void;
}

interface OllamaToolCall {
  function?: { name?: string; arguments?: Record<string, unknown> | string };
}

const MAX_ROUNDS = 8;

export function runAgent(
  s: Settings,
  history: ChatMessage[],
  systemPrompt: string,
  model: string,
  onToken: OnToken,
  onDone: OnDone,
  onError: OnError,
  onTool: OnToolEvent,
): AgentHandle {
  const controller = new AbortController();

  const convo: Array<Record<string, unknown>> = [
    { role: "system", content: systemPrompt },
    ...history.map((m) => ({ role: m.role, content: m.content })),
  ];

  const seenCalls = new Set<string>();

  (async () => {
    try {
      for (let round = 0; round < MAX_ROUNDS; round++) {
        const { content, calls } = await chatRound(s, model, convo, true, controller, onToken);

        if (!calls.length) {
          if (!content.trim()) {
            // Empty answer — small models sometimes choke on a large tool
            // schema block. Retry once as a plain chat without tools.
            const { content: plain } = await chatRound(s, model, convo, false, controller, onToken);
            onDone(plain.trim() || "…");
            return;
          }
          // no tool calls → this round WAS the final answer (already streamed)
          onDone(content);
          return;
        }

        // record the assistant's tool-call turn, then execute each tool
        convo.push({ role: "assistant", content, tool_calls: calls });
        for (const call of calls) {
          const name = call.function?.name ?? "";
          const rawArgs = call.function?.arguments;
          const args: Record<string, unknown> =
            typeof rawArgs === "string" ? safeParse(rawArgs) : (rawArgs ?? {});
          // Loop guard: don't re-run the exact same call twice in one turn.
          const sig = `${name}:${JSON.stringify(args)}`;
          if (seenCalls.has(sig)) {
            convo.push({
              role: "tool",
              content:
                "You already ran this exact tool call this turn — do not repeat it. Use its earlier result and answer the user now.",
              name,
            });
            continue;
          }
          seenCalls.add(sig);
          const tool = TOOLS[name];
          onTool(prettyTool(name, args));
          let result: string;
          try {
            result = tool ? await tool.run(args) : `Unknown tool: ${name}`;
          } catch (e) {
            result = `ERROR: ${(e as Error).message}`;
          }
          convo.push({ role: "tool", content: result, name });
        }
      }
      // Ran out of rounds — force one final, tool-free answer instead of failing.
      convo.push({
        role: "user",
        content:
          "Stop using tools now. Based on the tool results above, tell the user in one or two plain sentences what happened and whether the task succeeded.",
      });
      // no tools on this round → must answer in text
      const { content: finalText } = await chatRound(s, model, convo, false, controller, onToken);
      if (finalText.trim()) {
        onDone(finalText);
        return;
      }
      onError("The request needed too many tool steps. Please rephrase or narrow it down.");
    } catch (e) {
      if ((e as Error).name === "AbortError") onDone("");
      else onError((e as Error).message || "Agent failed");
    }
  })();

  return { abort: () => controller.abort() };
}

/**
 * One streaming /api/chat round. Content tokens are forwarded to the UI live;
 * emission stops the moment a tool call appears (that content is preamble,
 * not the answer). Returns the full content + any tool calls.
 */
async function chatRound(
  s: Settings,
  model: string,
  convo: Array<Record<string, unknown>>,
  withTools: boolean,
  controller: AbortController,
  onToken: OnToken,
): Promise<{ content: string; calls: OllamaToolCall[] }> {
  const send = (withThink: boolean, tools: boolean) =>
    fetch(`${s.ollamaUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        stream: true,
        keep_alive: "30m",
        ...(withThink ? thinkingOff(model) : {}),
        options: { temperature: s.temperature, num_ctx: OLLAMA_NUM_CTX },
        ...(tools ? { tools: toolSchemas() } : {}),
        messages: convo,
      }),
      signal: controller.signal,
    });

  // Graceful degradation on 400: some models reject the think flag, others
  // (e.g. vision-only models) reject tools — drop features until it works.
  let res = await send(true, withTools);
  if (res.status === 400) res = await send(false, withTools);
  if (res.status === 400 && withTools) res = await send(false, false);
  if (!res.ok || !res.body) {
    const detail = await res.text().catch(() => "");
    throw new Error(
      `Ollama error ${res.status}${detail ? `: ${detail.slice(0, 160)}` : ""}`,
    );
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  let content = "";
  const calls: OllamaToolCall[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split("\n");
    buf = lines.pop() ?? "";
    for (const line of lines) {
      if (!line.trim()) continue;
      let json: { error?: string; message?: { content?: string; tool_calls?: OllamaToolCall[] } };
      try {
        json = JSON.parse(line);
      } catch {
        continue; // partial frame
      }
      if (json.error) throw new Error(json.error);
      if (json.message?.tool_calls?.length) calls.push(...json.message.tool_calls);
      const tok = json.message?.content ?? "";
      if (tok) {
        content += tok;
        if (!calls.length) onToken(tok);
      }
    }
  }
  return { content, calls };
}

function safeParse(s: string): Record<string, unknown> {
  try {
    return JSON.parse(s);
  } catch {
    return {};
  }
}

function prettyTool(name: string, args: Record<string, unknown>): string {
  const map: Record<string, string> = {
    get_weather: `Checking weather in ${args.location ?? ""}`,
    web_search: `Searching the web for "${args.query ?? ""}"`,
    fetch_webpage: `Reading ${String(args.url ?? "a page").replace(/^https?:\/\//, "").slice(0, 40)}`,
    index_documents: `Indexing ${args.folder ?? "documents"}`,
    search_my_docs: `Searching your documents: "${args.query ?? ""}"`,
    save_skill: `Learning skill: ${args.name ?? ""}`,
    phone_notifications: "Checking phone notifications",
    search_files: `Searching your files for "${args.query ?? ""}"`,
    system_info: "Reading system status",
    analyze_screen: "Looking at your screen",
    set_volume: `Setting volume to ${args.level ?? ""}`,
    set_brightness: `Setting brightness to ${args.level ?? ""}`,
    control_media: `Media: ${args.action ?? ""}`,
    play_music: `Playing ${args.query ?? "music"}`,
    play_youtube: `YouTube: ${args.query ?? ""}`,
    open_url: `Opening ${args.url ?? "a page"}`,
    read_browser_page: "Reading the browser page",
    browser_javascript: "Driving Chrome",
    create_word_document: `Writing ${args.filename ?? "a document"}.docx`,
    create_excel_document: `Building ${args.filename ?? "a spreadsheet"}.xlsx`,
    phone_open_app: `Opening ${args.name ?? "app"} on phone`,
    phone_open_url: "Opening a page on phone",
    phone_play_youtube: `Phone YouTube: ${args.query ?? ""}`,
    phone_call: `Calling ${args.contact ?? ""}`,
    phone_media: `Phone: ${args.action ?? ""}`,
    phone_screen: "Looking at the phone screen",
    remember_face: `Memorizing ${args.name ?? "a"} face`,
    who_is_on_camera: "Looking at the camera",
    forget_face: `Forgetting ${args.name ?? ""}`,
    get_todays_events: "Checking today's calendar",
    get_unread_mail: "Checking unread mail",
    load_skill: `Loading skill: ${args.name ?? ""}`,
    set_reminder: "Setting a reminder",
    schedule_task: "Scheduling a task",
    open_app: `Opening ${args.name ?? ""}`,
    remember: "Saving to memory",
    create_reminder: "Creating a reminder",
    create_note: "Creating a note",
    run_shell: "Preparing a shell command",
    send_whatsapp: `Sending WhatsApp to ${args.contact ?? ""}`,
    get_datetime: "Checking the time",
  };
  return map[name] ?? `Using ${name}`;
}
