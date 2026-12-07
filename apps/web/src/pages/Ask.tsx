// Tanya Pegang (PRD 4.6.5): one question at a time to POST /v1/ask with the UI language, so the answer and any refusal
// follow the language the reader chose. The page shows the answer, whether it was declined, and the sources it read.
import { CLIENT_HEADERS } from "../api";
import { useState, type FormEvent } from "react";
import { Status } from "../components/Shell";
import { Ext } from "../components/Source";
import { fill } from "../i18n";
import { useUi } from "../ui";

interface Answer {
  lang: string;
  answer: string;
  refused: string | null;
  sources: string[];
}
type State = { s: "idle" } | { s: "sending" } | { s: "done"; a: Answer } | { s: "error"; text: string };

export function Ask() {
  const { t, lang, meta } = useUi();
  const p = t.askPage;
  const [question, setQuestion] = useState("");
  const [state, setState] = useState<State>({ s: "idle" });

  if (!meta) return <Status text={t.meta.loading} />;
  if (!meta.ask) return <Status text={p.off} />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const q = question.trim();
    if (!q) return setState({ s: "error", text: p.empty });
    setState({ s: "sending" });
    try {
      const res = await fetch("/v1/ask", { method: "POST", headers: { ...CLIENT_HEADERS, "content-type": "application/json" }, body: JSON.stringify({ question: q, lang }) });
      const body = (await res.json().catch(() => ({}))) as Partial<Answer> & { error?: string; max?: number };
      if (res.ok && typeof body.answer === "string") return setState({ s: "done", a: body as Answer });
      const text =
        res.status === 429 ? p.limited : res.status === 503 ? p.unavailable : body.error === "too_long" ? fill(p.tooLong, { max: body.max ?? "" }) : p.error;
      setState({ s: "error", text });
    } catch {
      setState({ s: "error", text: p.unavailable });
    }
  };

  const sending = state.s === "sending";
  return (
    <>
      <h1>{p.title}</h1>
      <p className="lead">{p.lead}</p>
      <p className="muted">{p.scope}</p>
      <form className="ask-form" onSubmit={submit} noValidate>
        <label htmlFor="question">{p.field}</label>
        <textarea
          id="question"
          name="question"
          rows={3}
          placeholder={p.placeholder}
          value={question}
          aria-invalid={state.s === "error"}
          aria-describedby={state.s === "error" ? "question-err" : undefined}
          onChange={(e) => {
            setQuestion(e.target.value);
            if (state.s === "error") setState({ s: "idle" });
          }}
        />
        {state.s === "error" ? (
          <p id="question-err" className="field-err" role="alert">
            {state.text}
          </p>
        ) : null}
        <button type="submit" disabled={sending} aria-busy={sending}>
          {sending ? p.sending : p.submit}
        </button>
      </form>
      {state.s === "done" ? (
        <section className="ask-answer" aria-live="polite" lang={state.a.lang}>
          <h2>{state.a.refused ? p.declined : p.answer}</h2>
          <p className="ask-text">{state.a.answer}</p>
          {state.a.sources.length ? (
            <>
              <h3>{p.sources}</h3>
              <ul className="ask-sources">
                {state.a.sources.map((s) => (
                  <li key={s}>
                    <Ext href={s}>{s}</Ext>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          <p className="muted">{p.note}</p>
        </section>
      ) : null}
    </>
  );
}
