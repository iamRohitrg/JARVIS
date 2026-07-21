/**
 * Vision engine — routes images to a local vision model.
 * Picks the configured vision model, or falls back to the first
 * vision-capable model available on the provider.
 */
import type { ModelInfo, Settings } from "@/types";
import { listModels } from "./ai";

export const VISION_PROMPT =
  "You are JARVIS's vision system. Analyze the image with precision: identify UI elements, " +
  "text, code, errors, charts, documents, objects, and layout. If it is a screenshot with a " +
  "problem or error, diagnose it and suggest a fix. Answer in a few short sentences unless " +
  "the user explicitly asks for detail — long answers feel slow.";

export async function resolveVisionModel(s: Settings): Promise<string | null> {
  if (s.visionModel) return s.visionModel;
  const models: ModelInfo[] = await listModels(s);
  return models.find((m) => m.vision)?.name ?? null;
}

/**
 * Downscale large images before sending to the model. Vision prompt-eval
 * cost scales with PIXELS (a 1568px image is ~4x the tokens of 768px), so
 * this is the single biggest latency lever. 1024px keeps screenshot text
 * readable while cutting eval time to less than half of the old 1568px.
 */
export async function prepareImage(dataUrl: string, maxDim = 1024): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      if (scale === 1) return resolve(dataUrl);
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}
