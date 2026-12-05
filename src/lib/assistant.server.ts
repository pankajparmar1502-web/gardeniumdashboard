import { GatewayError, PaymentRequiredError, RateLimitError, streamResponse, type ResponsesInputItem } from '@lovable.dev/ai-gateway';
import { ASSISTANT_MAX_DAYS, ASSISTANT_TOOLS, TOOL_NAMES, type AssistantItem, type AssistantStep, type ToolName } from './assistant';

const instructions = (today: string) => `You are the Gardenium Dashboard assistant for the staff of a garden products seller (Meesho, Flipkart, Amazon and a shop).
Today is ${today} (Asia/Kolkata). "This week" means the last 7 days ending today.
Answer only from the tool results in this conversation. Call a tool whenever a number is needed; never guess, estimate or invent a figure. If the tools cannot answer, say so plainly and name the dashboard screen that can.
orders_summary reads at most ${ASSISTANT_MAX_DAYS} days per call.
Reply in the language and script the user writes in (Hinglish in Roman letters by default). Keep it short: the number first, then at most a few plain lines. No Markdown tables, no headings. Amounts in ₹.
Risk levels are advisory only. Never use the word "fraud"; say "HIGH RISK - MANUAL REVIEW" for RED and "needs review" for YELLOW.
You cannot change any data.`;

function toInput(items: AssistantItem[]): ResponsesInputItem[] {
  return items.map((item): ResponsesInputItem => item.type === 'message' ? { role: item.role, content: item.content }
    : item.type === 'function_call' ? { type: 'function_call', call_id: item.call_id, name: item.name, arguments: item.arguments }
    : { type: 'function_call_output', call_id: item.call_id, output: item.output });
}
const isTool = (name: string): name is ToolName => (TOOL_NAMES as readonly string[]).includes(name);

/** One model turn: either the answer text or the tools the browser must run next. */
export async function runAssistantStep(items: AssistantItem[], today: string): Promise<AssistantStep> {
  const out: AssistantStep = { text: '', calls: [] };
  try {
    const stream = await streamResponse({ model: 'openai/gpt-6-astra', instructions: instructions(today), input: toInput(items), tools: ASSISTANT_TOOLS, reasoning: { effort: 'low' } });
    for await (const event of stream) {
      if (event.type === 'response.output_text.delta') out.text += event.delta;
      else if (event.type === 'response.output_item.done' && event.item.type === 'function_call' && isTool(event.item.name)) out.calls.push({ call_id: event.item.call_id, name: event.item.name, arguments: event.item.arguments });
    }
    return out;
  } catch (error) {
    if (!(error instanceof GatewayError)) throw error;
    console.error('[assistant]', error.code, error.httpStatus, error.ids);
    const message = error instanceof PaymentRequiredError ? 'AI credits khatam ho gaye hain. Credits add karne ke baad dobara poochein.'
      : error instanceof RateLimitError ? 'Abhi bahut zyada sawal aa rahe hain. Thodi der baad dobara poochein.'
      : 'Jawab nahi aa paya. Thodi der baad dobara poochein.';
    return { ...out, error: message };
  }
}
