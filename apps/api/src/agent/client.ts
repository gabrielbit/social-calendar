import Anthropic from "@anthropic-ai/sdk";
import { env } from "../config.js";

export const AGENT_MODEL = "claude-sonnet-5-6";

let client: Anthropic | null = null;

export function agentConfigured(): boolean {
  return Boolean(env.ANTHROPIC_API_KEY?.trim());
}

export function getAnthropic(): Anthropic {
  client ??= new Anthropic({ apiKey: env.ANTHROPIC_API_KEY?.trim() });
  return client;
}
