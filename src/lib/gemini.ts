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

  const model = process.env.GEMINI_MODEL?.trim() || "gemini-3.1-flash-lite";
  const signal = AbortSignal.timeout(timeoutMs);
  let result: GeminiResponse;

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
        cache: "no-store",
        signal,
        body: JSON.stringify({
          contents: [{ role: "user", parts: [{ text: prompt }] }],
          ...(systemInstruction ? { systemInstruction: { parts: [{ text: systemInstruction }] } } : {}),
          generationConfig: {
            temperature,
            maxOutputTokens,
            responseMimeType: "application/json",
            responseJsonSchema,
          },
        }),
      }
    );

    if (!response.ok) throw new Error(`Gemini API returned HTTP ${response.status}.`);
    result = await response.json() as GeminiResponse;
  } catch (error) {
    if (signal.aborted) throw new Error(`Gemini request timed out after ${timeoutMs}ms.`);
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
