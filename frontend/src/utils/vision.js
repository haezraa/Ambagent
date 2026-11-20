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
    case 'openrouter':
      return /vision|-vl|gemini|gpt-4o|gpt-4\.1|gpt-5|claude|qwen.*vl|llava|pixtral|internvl/.test(m);
    case 'github':
      return /gpt-4o|gpt-4\.1|gpt-5|phi-4|llama-3\.2/.test(m);
    case 'groq':
      return /llama-4|llama-3\.2|vision|maverick|scout/.test(m);
    case 'mistral':
      return /pixtral|vision|magistral|mistral-medium|mistral-large/.test(m);
    case 'nvidia':
      return /vision|-vl|llava|nemotron|pixtral/.test(m);
    case 'sambanova':
      return /llama-4|vision|-vl/.test(m);
    case 'nous':
      return /vision|-vl/.test(m);
    case 'cerebras':
      return false;                      // text-only lineup
    case 'ollama':
      return /qwen3\.5|qwen2\.5-?vl|qwen3-vl|llava|gemma3|minicpm-v|moondream|llama3\.2-vision|vision/.test(m);
    default:
      return /vision|-vl|llava|gemini|gpt-4o/.test(m);
  }
}
