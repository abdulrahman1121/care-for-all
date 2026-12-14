import { useCallback, useEffect, useRef, useState } from "react";
import { callApi } from "../lib/api.ts";
import { browserTimeZone, groupByPerson, KIND_LABEL, parseInsights, patternsErrorMessage, type PatternsResult } from "../lib/insights.ts";

/*
  The Patterns module: calm observations about changes in a person's logged notes, naps and attendance, worked out by
  the backend from the organization's own logs and check-ins. It never says what a change MEANS: every observation is
  numbers plus "an observation, not a conclusion", and the disclaimer is always on screen.
  Failure design: loading, an error with Try again (the last good answer stays visible while a refresh runs or fails),
  a response that is not the expected shape is refused, and an old answer can never overwrite a newer one.
*/
type State = { status: "loading" } | { status: "ready"; result: PatternsResult } | { status: "error"; message: string };

export default function Patterns() {
  const [state, setState] = useState<State>({ status: "loading" });
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const latest = useRef(0);
  const mounted = useRef(true);
  // Set to true on EVERY mount: React's development mode mounts, unmounts and mounts again.
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  const load = useCallback(async () => {
    const ticket = ++latest.current;
    setRefreshing(true);
    setError("");
    try {
      const json = await callApi(`/api/insights?tz=${encodeURIComponent(browserTimeZone())}`);
      const result = parseInsights(json);
      if (mounted.current && ticket === latest.current) setState({ status: "ready", result });
    } catch (caught: unknown) {
      if (!mounted.current || ticket !== latest.current) return;
      const message = patternsErrorMessage(caught);
      setState((current) => (current.status === "ready" ? current : { status: "error", message }));
      setError(message);
    } finally {
      if (mounted.current && ticket === latest.current) setRefreshing(false);
    }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const result = state.status === "ready" ? state.result : null;
  const groups = result ? groupByPerson(result.observations) : [];

  return (
    <section aria-labelledby="patterns-heading" className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="patterns-heading" className="text-2xl font-extrabold tracking-tight">Patterns</h2>
          <p className="mt-1 text-lg text-ink/80">Changes we noticed in your daily log and check-ins.</p>
        </div>
        <button type="button" onClick={() => void load()} disabled={refreshing} className="rounded-xl border border-line px-5 py-3 text-lg font-bold disabled:opacity-50">
          {refreshing ? "Checking…" : "Check again"}
        </button>
      </div>

      <p className="rounded-xl border border-line bg-accent-tint p-4 text-lg">
        {result?.disclaimer ?? "These are observations from your own logs, not diagnoses or conclusions."} If you are worried about someone, talk to the people who know them and to a qualified professional.
      </p>

      {state.status === "loading" && <p className="text-lg">Looking at your recent logs…</p>}
      {state.status === "error" && (
        <div role="alert" className="space-y-3">
          <p className="text-lg font-semibold text-red-700">{state.message}</p>
        </div>
      )}
      {state.status === "ready" && error && <p role="alert" className="text-lg font-semibold text-red-700">{error} The list below may be out of date.</p>}

      {result && (
        <>
          <p className="text-lg">
            {result.peopleWithEnoughHistory === 0
              ? "There isn't enough history yet to notice changes. Observations start to appear once a person has about five weeks of check-ins and log entries."
              : `${result.peopleWithEnoughHistory} of ${result.peopleConsidered} ${result.peopleConsidered === 1 ? "person has" : "people have"} enough history to look at.`}
          </p>
          {result.truncated && <p className="text-base text-ink/70">Your organization is large, so only part of the data was looked at.</p>}
          {result.skipped > 0 && <p className="text-base text-ink/70">{result.skipped} {result.skipped === 1 ? "record" : "records"} couldn't be read and {result.skipped === 1 ? "was" : "were"} left out.</p>}
          {result.peopleWithEnoughHistory > 0 && groups.length === 0 && <p className="text-lg font-semibold">Nothing stands out right now.</p>}
          <ul className="space-y-4">
            {groups.map((group) => (
              <li key={group.personId} className="space-y-3 rounded-xl border border-line bg-white p-4">
                <h3 className="text-xl font-extrabold">{group.personName}</h3>
                <ul className="space-y-3">
                  {group.items.map((item) => (
                    <li key={item.kind} className="space-y-1">
                      <p className="text-lg font-bold">
                        <span className="mr-2 rounded-full bg-accent-tint px-2 py-0.5 text-base font-semibold text-accent-deep">{KIND_LABEL[item.kind]}</span>
                        {item.title}
                      </p>
                      <p className="text-lg">{item.detail}</p>
                      {item.windowStart && item.windowEnd && (
                        <p className="text-base text-ink/70">Looked at {item.windowStart.toLocaleDateString(undefined, { month: "short", day: "numeric" })} to {item.windowEnd.toLocaleDateString(undefined, { month: "short", day: "numeric" })}</p>
                      )}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
