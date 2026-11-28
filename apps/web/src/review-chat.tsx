import { monthLabel } from "../../../packages/shared/month.ts";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowUpRight,
  CalendarDays,
  ClipboardList,
  Compass,
  FileText,
  Layers,
  MessageSquare,
  Plus,
  Send,
  TrendingUp,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import type { answerReview, ChatContext } from "../../api/src/review-chat.ts";
import {
  apiBase,
  filterOptionsQuery,
  getSchoolOptions,
  type SchoolOption as School,
} from "./api.ts";
import { filterQuery, resolveFilters } from "./filters.ts";
import { Sidebar } from "./sidebar-nav.tsx";

type Answer = ReturnType<typeof answerReview>;
type Turn = { id: number; question: string; reply?: Answer; failed?: boolean };
const starters = [
  {
    title: "Meeting brief",
    question: "Prepare a meeting brief",
    description: "Summarize outcomes and follow-ups.",
    icon: ClipboardList,
  },
  {
    title: "Attendance trend",
    question: "How did attendance change?",
    description: "Compare attendance across months.",
    icon: TrendingUp,
  },
  {
    title: "Risk drivers",
    question: "Which indicator determines the risk band?",
    description: "Find the indicator behind the rating.",
    icon: Compass,
  },
];
function Conversation({
  initial,
  months,
  schools,
}: {
  initial: ChatContext;
  months: string[];
  schools: School[];
}) {
  const [context, setContext] = useState(initial);
  const [schoolInput, setSchoolInput] = useState("");
  const [question, setQuestion] = useState("");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const schoolListId = useId();
  const sequence = useRef(0);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (turns.length) bottom.current?.scrollIntoView({ block: "nearest" });
  }, [turns]);
  async function ask(text: string) {
    const prompt = text.trim();
    if (!prompt || request.current) return;
    const input = schoolInput.trim().toLowerCase();
    const school =
      input &&
      schools.find(
        (s) => s.code.toLowerCase() === input || s.name.toLowerCase() === input,
      );
    if (input && !school) {
      setError("Choose a listed school or clear the school field.");
      return;
    }
    setError("");
    setBusy(true);
    setQuestion("");
    const controller = new AbortController();
    request.current = controller;
    const id = ++sequence.current;
    setTurns((t) => [...t, { id, question: prompt }]);
    try {
      const res = await fetch(`${apiBase}/api/review/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          question: prompt,
          context: {
            ...context,
            ...(school
              ? { district: undefined, block: undefined, school: school.code }
              : { school: undefined }),
          },
        }),
      });
      if (!res.ok) throw new Error("Review request failed");
      const reply: Answer = await res.json();
      setTurns((t) =>
        t.map((item) => (item.id === id ? { ...item, reply } : item)),
      );
      setContext(reply.context);
      setSchoolInput(reply.context.school ?? "");
    } catch {
      if (!controller.signal.aborted) {
        setTurns((t) =>
          t.map((item) => (item.id === id ? { ...item, failed: true } : item)),
        );
        setQuestion(prompt);
      }
    } finally {
      request.current = null;
      setBusy(false);
    }
  }
  function clear() {
    setContext(initial);
    setSchoolInput("");
    setQuestion("");
    setError("");
    setTurns([]);
    field.current?.focus();
  }
  const reviewQuery = new URLSearchParams();
  for (const key of ["month", "district", "block", "grade", "subject"] as const)
    if (context[key]) reviewQuery.set(key, String(context[key]));
  return (
    <div className="shell">
      <Sidebar query={reviewQuery.toString()}>
        <div className="filter-fields chat-filters">
          <label className="filter-field">
            Reporting month
            <select
              disabled={busy}
              value={context.month}
              onChange={(e) =>
                setContext({ ...context, month: e.target.value })
              }
            >
              {months.map((m) => (
                <option key={m} value={m}>
                  {monthLabel(m)}
                </option>
              ))}
            </select>
          </label>
          <label className="filter-field">
            School name or code
            <input
              disabled={busy}
              list={schoolListId}
              placeholder="All schools in scope"
              value={schoolInput}
              onChange={(e) => {
                setSchoolInput(e.target.value);
                setError("");
              }}
            />
          </label>
          <SchoolOptions schools={schools} id={schoolListId} />
        </div>
      </Sidebar>
      <main className="content chat-page">
        <header className="chat-mast">
          <div className="chat-contours" aria-hidden="true" />
          <div className="chat-mast-content">
            <h1>Review chat</h1>
            <p>Explore school performance and prepare your monthly review.</p>
            <div className="chat-meta">
              <span>
                <CalendarDays size={15} aria-hidden="true" />
                {context.month && monthLabel(context.month)}
              </span>
              <span>
                <Layers size={15} aria-hidden="true" />
                {[
                  context.school ||
                    context.block ||
                    context.district ||
                    "All schools",
                  context.grade && `Grade ${context.grade}`,
                  context.subject,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            </div>
          </div>
        </header>
        <section className="chat-panel" aria-label="Conversation">
          <div className="chat-toolbar">
            <h2>
              <MessageSquare size={18} aria-hidden="true" />
              Conversation
            </h2>
            {turns.length > 0 && (
              <button disabled={busy} type="button" onClick={clear}>
                <Plus size={15} aria-hidden="true" />
                New conversation
              </button>
            )}
          </div>
          {!turns.length && (
            <div className="chat-start">
              <h3>What would you like to review?</h3>
              <div className="chat-starters">
                {starters.map(
                  ({ title, question, description, icon: Icon }) => (
                    <button
                      key={title}
                      type="button"
                      onClick={() => void ask(question)}
                    >
                      <span className="starter-icons">
                        <Icon size={21} aria-hidden="true" />
                        <ArrowUpRight size={15} aria-hidden="true" />
                      </span>
                      <strong>{title}</strong>
                      <span>{description}</span>
                    </button>
                  ),
                )}
              </div>
            </div>
          )}
          <div role="log" aria-label="Review conversation" aria-live="polite">
            {turns.map((turn) => (
              <article key={turn.id} className="chat-turn">
                <p className="chat-question">{turn.question}</p>
                {turn.failed ? (
                  <p role="alert">
                    Could not reach the review service. Your question is ready
                    to resend.
                  </p>
                ) : !turn.reply ? (
                  <output>Reading records…</output>
                ) : (
                  <>
                    {turn.reply.message && <p>{turn.reply.message}</p>}
                    {turn.reply.answers.map((a) => (
                      <section key={a.month} className="chat-answer">
                        <h3>
                          {monthLabel(a.month)} · {a.scope}
                        </h3>
                        <ul>
                          {a.lines.map((line) => (
                            <li key={line}>{line}</li>
                          ))}
                        </ul>
                        <small>
                          <FileText size={14} aria-hidden="true" />
                          {a.source} · {a.rows.toLocaleString()} matching
                          school-month records
                        </small>
                      </section>
                    ))}
                  </>
                )}
              </article>
            ))}
          </div>
          <div ref={bottom} />
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void ask(question);
            }}
            className="chat-form"
          >
            <label>
              <span className="sr-only">Ask a question</span>
              <input
                ref={field}
                maxLength={500}
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder={
                  turns.length
                    ? "Ask a follow-up question…"
                    : "Ask about a school, month or indicator…"
                }
              />
            </label>
            <button type="submit" disabled={busy || !question.trim()}>
              <Send size={16} aria-hidden="true" /> Send
            </button>
          </form>
          <p className="chat-note">
            <FileText size={13} aria-hidden="true" /> Answers use the imported
            synthetic school records.
          </p>
          {error && <p role="alert">{error}</p>}
        </section>
      </main>
    </div>
  );
}
function SchoolOptions({ schools, id }: { schools: School[]; id: string }) {
  return (
    <datalist id={id}>
      {schools.map((s) => (
        <option key={s.code} value={s.code}>
          {s.name}
        </option>
      ))}
    </datalist>
  );
}
export function ReviewChat() {
  const [params] = useSearchParams();
  const meta = useQuery(filterOptionsQuery);
  const schools = useQuery({
    queryKey: ["chat-school-options"],
    queryFn: ({ signal }) => getSchoolOptions(signal),
  });
  if (meta.data && schools.data && meta.data.months.length) {
    const filters = resolveFilters(params, meta.data);
    const initial: ChatContext = {
      month: filters.month,
      district: filters.district || undefined,
      block: filters.block || undefined,
      grade: filters.grade
        ? (Number(filters.grade) as ChatContext["grade"])
        : undefined,
      subject: (filters.subject as ChatContext["subject"]) || undefined,
    };
    return (
      <Conversation
        key={filterQuery(filters).toString()}
        initial={initial}
        months={meta.data.months}
        schools={schools.data}
      />
    );
  }
  return (
    <div className="shell">
      <Sidebar></Sidebar>
      <main className="content">
        <h1>Review chat</h1>
        {meta.isError || schools.isError ? (
          <button
            type="button"
            onClick={() => {
              void meta.refetch();
              void schools.refetch();
            }}
          >
            Retry loading school records
          </button>
        ) : meta.data?.months.length === 0 ? (
          <p>No imported reporting months yet.</p>
        ) : (
          <output>Loading school records…</output>
        )}
      </main>
    </div>
  );
}
