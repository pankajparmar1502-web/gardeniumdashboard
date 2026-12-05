import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useServerFn } from '@tanstack/react-start';
import { MessageCircle, Send, Trash2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { cn } from '@/lib/utils';
import { assistantStep } from '@/lib/assistant.functions';
import { runAssistantTool } from '@/lib/assistant-data';
import type { AssistantItem } from '@/lib/assistant';

type Message = { role: 'user' | 'assistant'; content: string; failed?: boolean };
const SUGGESTIONS = ['Aaj kitne orders dispatch hue?', 'Pichle 7 din ke top 5 SKU?', 'Kitne SKU ki listing baki hai?', 'Kal kitne returns aaye?'];
const MAX_STEPS = 6;
const KEEP = 20;

export function AssistantChat() {
  const qc = useQueryClient();
  const step = useServerFn(assistantStep);
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState('');
  const [status, setStatus] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) end.current?.scrollIntoView({ block: 'end' }); }, [open, messages, status]);

  async function ask(question: string) {
    const content = question.trim();
    if (!content || status) return;
    const history = [...messages.filter(m => !m.failed), { role: 'user' as const, content }];
    setMessages([...messages, { role: 'user', content }]); setText(''); setStatus('Soch raha hoon…');
    const items: AssistantItem[] = history.slice(-KEEP).map(m => ({ type: 'message', role: m.role, content: m.content }));
    try {
      for (let round = 0; round < MAX_STEPS; round++) {
        const result = await step({ data: { items } });
        if (result.error) { setMessages(list => [...list, { role: 'assistant', content: result.error ?? '', failed: true }]); return; }
        if (!result.calls.length) { setMessages(list => [...list, { role: 'assistant', content: result.text.trim() || 'Iska jawab nahi mila.', failed: !result.text.trim() }]); return; }
        setStatus('Dashboard ka data dekh raha hoon…');
        for (const call of result.calls) {
          items.push({ type: 'function_call', call_id: call.call_id, name: call.name, arguments: call.arguments });
          items.push({ type: 'function_call_output', call_id: call.call_id, output: await runAssistantTool(qc, call.name, call.arguments) });
        }
        setStatus('Jawab likh raha hoon…');
      }
      setMessages(list => [...list, { role: 'assistant', content: 'Ye sawal bahut bada hai. Chhote hisson me poochein.', failed: true }]);
    } catch (error) {
      setMessages(list => [...list, { role: 'assistant', content: error instanceof Error && /access/i.test(error.message) ? error.message : 'Jawab nahi aa paya. Dobara poochein.', failed: true }]);
    } finally { setStatus(null); }
  }

  return <>
    {open && <section aria-label="Dashboard assistant" className="fixed bottom-20 right-3 z-30 flex h-[min(34rem,calc(100dvh-6.5rem))] w-[min(24rem,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-lg border bg-card shadow-lg">
      <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-b bg-sidebar px-3 py-2 text-sidebar-foreground">
        <div className="min-w-0"><h2 className="truncate text-sm font-semibold">Gardenium Assistant</h2><p className="truncate text-xs text-sidebar-foreground/70">Orders, SKU, returns aur pending kaam poochein</p></div>
        <div className="flex shrink-0 gap-1">
          <Button size="icon" variant="ghost" className="size-8 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground" aria-label="Clear chat" title="Clear chat" disabled={!messages.length || status !== null} onClick={() => setMessages([])}><Trash2 className="size-4" /></Button>
          <Button size="icon" variant="ghost" className="size-8 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground" aria-label="Close assistant" onClick={() => setOpen(false)}><X className="size-4" /></Button>
        </div>
      </header>
      <div role="log" aria-label="Chat messages" className="flex-1 space-y-3 overflow-y-auto p-3">
        {!messages.length && <div className="space-y-2">
          <p className="text-sm text-muted-foreground">Namaste! Apne dashboard ke data ke baare me kuch bhi poochein. Main sirf dashboard ka data padhta hoon, kuch badalta nahi.</p>
          <div className="flex flex-wrap gap-2">{SUGGESTIONS.map(s => <Button key={s} size="sm" variant="outline" className="h-auto whitespace-normal py-1.5 text-left" onClick={() => void ask(s)}>{s}</Button>)}</div>
        </div>}
        {messages.map((m, i) => <div key={i} className={cn('flex', m.role === 'user' ? 'justify-end' : 'justify-start')}>
          <p className={cn('max-w-[85%] whitespace-pre-wrap break-words rounded-lg px-3 py-2 text-sm', m.role === 'user' ? 'bg-primary text-primary-foreground' : m.failed ? 'border border-destructive/40 bg-destructive/10' : 'bg-muted')}>{m.content}</p>
        </div>)}
        {status && <p role="status" className="text-xs text-muted-foreground">{status}</p>}
        <div ref={end} />
      </div>
      <form className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-2 border-t p-2" onSubmit={e => { e.preventDefault(); void ask(text); }}>
        <Textarea aria-label="Apna sawal likhein" rows={1} maxLength={1000} placeholder="Apna sawal likhein…" className="max-h-28 min-h-9 resize-none" value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void ask(text); } }} />
        <Button type="submit" size="icon" aria-label="Send" disabled={!text.trim() || status !== null}><Send className="size-4" /></Button>
      </form>
    </section>}
    <Button aria-label={open ? 'Close assistant' : 'Open assistant'} aria-expanded={open} className="fixed bottom-4 right-3 z-30 h-12 rounded-full px-4 shadow-lg" onClick={() => setOpen(!open)}>{open ? <X className="size-5" /> : <><MessageCircle className="size-5" />Ask AI</>}</Button>
  </>;
}
