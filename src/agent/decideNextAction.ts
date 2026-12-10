import { AgentDecisionSchema, type AgentDecision, type AgentState } from "@/agent/types";
import { generateGeminiText } from "@/lib/gemini";

function summarizeState(state: AgentState): string {
  return [
    `Status: ${state.currentStatus}`,
    `Step: ${state.currentStep}`,
    `Evidence count: ${state.evidence.length}`,
    `Confidence: ${state.confidence}`,
    `Qualification score: ${state.qualificationScore}`,
    `Recommended project: ${state.recommendedProject || "none"}`,
    `Recommended service: ${state.recommendedService || "none"}`,
    `Uncertainties: ${state.uncertainties.join(" | ") || "none"}`,
    `Conflicts: ${state.conflicts.length}`,
    `Research calls: ${state.researchCallCount}`,
  ].join("\n");
}

export async function decideNextAction(state: AgentState, allowedActions: string[]): Promise<AgentDecision> {
  const result = await generateGeminiText({
    systemInstruction: [
      "You are a bounded lead-analysis controller.",
      "Choose exactly one next action from the allowed actions.",
      "Do not output chain-of-thought.",
      "Return only structured JSON.",
      `Allowed actions: ${allowedActions.join(", ")}`,
    ].join("\n"),
    prompt: `Current state:\n${summarizeState(state)}\n\nLead input:\n${state.originalLeadInput.slice(0, 1000)}`,
    responseJsonSchema: {
      type: "object",
      properties: {
        action: { type: "string", enum: allowedActions },
        reason: { type: "string" },
        missingInformation: { type: "array", items: { type: "string" } },
        confidence: { type: "number", minimum: 0, maximum: 1 },
      },
      required: ["action", "reason", "confidence"],
    },
    temperature: 0.1,
    maxOutputTokens: 512,
    timeoutMs: 15000,
  });
  return AgentDecisionSchema.parse(JSON.parse(result));
}
