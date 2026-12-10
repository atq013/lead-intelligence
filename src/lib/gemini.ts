import { setTimeout as delay } from "node:timers/promises";

const DEFAULT_MODEL = "gemini-3.1-flash-lite";
const FALLBACK_MODEL = "gemini-3.5-flash-lite";
const transientStatuses = new Set([500, 502, 503, 504]);

export class GeminiUnavailableError extends Error {}

type GeminiRequest = {
  prompt: string;
  systemInstruction?: string;
  responseJsonSchema?: Record<string, unknown>;
  temperature: number;
  maxOutputTokens: number;
  timeoutMs: number;
};

type GeminiResponse = {
  candidates?: {
    finishReason?: string;
    content?: { parts?: { text?: string; thought?: boolean }[] };
  }[];
};

export async function generateGeminiText({
  prompt,
  systemInstruction,
  responseJsonSchema,
  temperature,
  maxOutputTokens,
  timeoutMs,
}: GeminiRequest): Promise<string> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) throw new Error("Missing GEMINI_API_KEY in the server environment.");

  const model = process.env.GEMINI_MODEL?.trim() || DEFAULT_MODEL;
  const fallbackModel = model === FALLBACK_MODEL ? DEFAULT_MODEL : FALLBACK_MODEL;
  const signal = AbortSignal.timeout(timeoutMs);
  const body = JSON.stringify({
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    ...(systemInstruction ? { systemInstruction: { parts: [{ text: systemInstruction }] } } : {}),
    generationConfig: {
      temperature,
      maxOutputTokens,
      responseMimeType: "application/json",
      responseJsonSchema,
    },
  });

  const requestModel = (modelName: string) =>
    fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        cache: "no-store",
        signal,
        body,
      }
    );

  let result: GeminiResponse;

  try {
    let response = await requestModel(model);
    if (transientStatuses.has(response.status)) {
      console.warn(`[GEMINI] ${model} returned HTTP ${response.status}. Trying ${fallbackModel}.`);
      await response.body?.cancel();
      await delay(1000 + Math.random() * 250, undefined, { signal });
      response = await requestModel(fallbackModel);
      if (transientStatuses.has(response.status)) {
        await response.body?.cancel();
        throw new GeminiUnavailableError(`Gemini models are temporarily unavailable (HTTP ${response.status}). Please try again shortly.`);
      }
    }

    if (!response.ok) throw new Error(`Gemini API returned HTTP ${response.status}.`);
    result = await response.json() as GeminiResponse;
  } catch (error) {
    if (signal.aborted) throw new GeminiUnavailableError(`Gemini request timed out after ${timeoutMs}ms. Please try again shortly.`);
    throw error;
  }

  const candidate = result.candidates?.[0];
  const text = candidate?.content?.parts
    ?.filter((part) => !part.thought)
    .map((part) => part.text ?? "")
    .join("")
    .trim();

  if (!text || candidate?.finishReason === "MAX_TOKENS") {
    throw new Error("Gemini returned no complete JSON response.");
  }

  return text;
}
