export interface AgentPreset {
  model: string
  baseUrl: string
  systemPrompt: string
  maxSteps: number
}

export const DEFAULT_AGENT_PRESET: Readonly<AgentPreset> = Object.freeze({
  model: 'deepseek-v4-flash',
  baseUrl: 'https://api.deepseek.com',
  systemPrompt: 'You are a helpful assistant. Use available tools only when needed.',
  maxSteps: 8,
})
