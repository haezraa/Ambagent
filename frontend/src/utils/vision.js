/**
 * Heuristic vision capability check, used only for a UI warning.
 * The backend still guards the real call — a wrong guess only changes the hint.
 */
export function supportsVision(providerId, model) {
  if (!model) return false;
  const id = String(providerId || '').toLowerCase();
  const m = String(model).toLowerCase();

  // Image-generation / embedding models never take image input.
  if (/embedding|tts|imagen|veo|image-generation|audio/.test(m)) return false;

  switch (id) {
    case 'gemini':
      return true;                       // 2.x/3.x flash & pro are multimodal
    case 'openai':
      return /gpt-4o|gpt-4\.1|gpt-5|o3|o4/.test(m);
    case 'openrouter':
      return /vision|-vl|gemini|gpt-4o|gpt-4\.1|gpt-5|claude|qwen.*vl|llava|pixtral|internvl/.test(m);
    case 'deepseek':
      return false;                      // deepseek-chat / reasoner are text-only
    case 'ollama':
      return /qwen3\.5|qwen2\.5-?vl|qwen3-vl|llava|gemma3|minicpm-v|moondream|llama3\.2-vision|vision/.test(m);
    default:
      return /vision|-vl|llava|gemini|gpt-4o/.test(m);
  }
}
