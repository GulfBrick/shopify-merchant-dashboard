"use client";

import { useEffect, useRef, useState } from "react";
import { Bookmark, X } from "lucide-react";
import { ReportNavigation } from "./ui/report-navigation";
import { QuestionComposer } from "./question-composer";
import { streamQuestion, type ChartReport } from "@/lib/chat-stream";
import { formatRange } from "@/lib/display";
import type { OverviewPeriod } from "@/lib/overview";
import { AnswerReport, PendingChart, StatusMessage } from "./report-view";
import { SalesDashboard, type DashboardView } from "./ui/corbel-sales-dashboard";

type Answer = {
  id: string; question: string; period?: string; report?: ChartReport;
  message?: string; error?: boolean; saved?: boolean;
};

const sources = { sample: "Sample orders", apparel: "Fictional apparel orders", private: "Private order history" };

export function Dashboard({ periods, source }: { periods: OverviewPeriod[]; source: ChartReport["source"] }) {
  const [draft, setDraft] = useState("");
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [overview, setOverview] = useState<DashboardView>({ date: 0, scope: "all", index: 0, mode: "bars" });
  const [savedView, setSavedView] = useState(false);
  const requests = useRef(new Map<string,AbortController>());
  const help = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const saved = answers.filter(a => a.saved);
  const visible = savedView ? saved : answers;

  useEffect(() => {
    const active = requests.current;
    return () => active.forEach(controller => controller.abort());
  }, []);

  function update(id: string, patch: Partial<Answer>) {
    setAnswers(prev => prev.map(item => item.id === id ? {...item, ...patch} : item));
  }

  async function ask(value: string, retryId?: string) {
    const question = value.trim();
    if (!question) { input.current?.focus(); return; }
    const id = retryId ?? crypto.randomUUID();
    if (requests.current.has(id)) return;
    const controller = new AbortController();
    requests.current.set(id, controller);
    if (retryId) update(id, {message: undefined, error: false});
    else {
      setDraft("");
      setAnswers(prev => [{id, question}, ...prev]);
      window.scrollTo({ top: 0, behavior: "instant" });
    }
    try {
      await streamQuestion(question, controller.signal, event => {
        if (event.type === "status") update(id, { period: formatRange(event) });
        if (event.type === "report") update(id, { report: event.report });
        if (event.type === "text") update(id, { message: event.text });
      });
    } catch (error) {
      const cancelled = controller.signal.aborted;
      // A later protocol error must not be hidden by a report that arrived first.
      update(id, {report: undefined, saved: false, error: !cancelled, message: cancelled ? "Request cancelled." :
        error instanceof Error ? error.message : "Report unavailable. Please try again."});
    } finally {
      requests.current.delete(id);
    }
  }

  function runReport(question: string) {
    setSavedView(false);
    void ask(question);
  }

  return <div className="store-layout">
    <ReportNavigation sourceLabel={sources[source]} savedView={savedView} count={saved.length} apparel={source === "apparel"}
      change={value => { setSavedView(value); window.scrollTo(0, 0); }}
      ask={runReport} openHelp={() => help.current?.showModal()} />
    <main className="workspace">
      <div className="page-heading">
        <h1 key={String(savedView)}>{savedView ? "Saved reports" : "Sales & returns"}</h1>
        {!savedView && <QuestionComposer apparel={source === "apparel"} input={input}
          draft={draft} change={setDraft} ask={runReport} />}
      </div>
      {savedView && !saved.length && <section className="panel no-data">
        <Bookmark />Save a chart using its bookmark icon. Saved reports stay here until you reload.
        <button className="text-action" onClick={() => setSavedView(false)}>Back to dashboard</button>
      </section>}
      {visible.map(answer =>
        <article className="panel answer" key={answer.id} aria-label={answer.question}>
          <div className="asked"><h2>{answer.question}</h2></div>
          <div className="answer-content" aria-live="polite">
            {answer.report ? <AnswerReport report={answer.report} saved={!!answer.saved}
              toggle={() => update(answer.id, {saved: !answer.saved})} />
              : answer.message ? <StatusMessage message={answer.message} error={!!answer.error}
                  retry={canRetry => { if (canRetry) {
                    void ask(answer.question, answer.id);
                  } else { setDraft(answer.question); input.current?.focus(); } }} />
              : <PendingChart period={answer.period} cancel={() => requests.current.get(answer.id)?.abort()} />}
          </div>
        </article>)}
      {!savedView && <SalesDashboard periods={periods} view={overview} onChange={setOverview} />}
    </main>
    <dialog ref={help} aria-label="About this dashboard">
      <div className="report-heading"><h2>About this dashboard</h2>
        <button className="icon-button" aria-label="Close help" onClick={() => help.current?.close()}><X /></button>
      </div>
      <p>{source === "private" ? "You’re viewing a private order export." : "These orders and shoppers are fictional."} The reporting period runs from May 1 to October 27, 2025. Amounts are displayed in USD. Export downloads just the five overview totals for the selected channel and dates.</p>
      <p>Channel and date controls change only the overview. The dock runs its own reports. Include dates in each question, such as “Which products came back last week?” Weeks run Monday to Sunday.</p>
      {source === "apparel" && <p>Rolling days end October 26. Vague or missing periods use September 27 through October 26. “This month” includes October 27.</p>}
      <p>Questions go to OpenRouter. Order rows stay on the server. Bookmarks last until you reload the page.</p>
    </dialog>
  </div>;
}
