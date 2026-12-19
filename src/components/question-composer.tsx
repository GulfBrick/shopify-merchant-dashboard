import type { Ref } from "react";
import { MessageSquare } from "lucide-react";

type ComposerProps = {
  apparel: boolean;
  input: Ref<HTMLInputElement>;
  draft: string;
  change: (question: string) => void;
  ask: (question: string) => void;
};

export function QuestionComposer({ apparel, input, draft, change, ask }: ComposerProps) {
  return <section className="ask" aria-label="Ask about your orders">
    <form onSubmit={event => { event.preventDefault(); ask(draft); }}>
      <MessageSquare aria-hidden="true" />
      <input aria-label="Ask about your store" aria-describedby="question-note" maxLength={1000}
        autoComplete="off" placeholder="Ask about your orders…" value={draft}
        ref={input} onChange={event => change(event.target.value)} />
      <button type="submit">Ask</button>
    </form>
    <p id="question-note">OpenRouter receives your question. Omit personal details.
      {apparel && " Default period is the last 30 complete days."}</p>
  </section>;
}
