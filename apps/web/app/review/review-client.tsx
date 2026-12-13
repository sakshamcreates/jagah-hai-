"use client";

import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { SurveyApiError, type Session } from "../survey/survey-api";
import { ObservationQueue } from "./observation-queue";
import {
  message,
  reviewerRequest,
  reviewerWrite,
  type CaseSummary,
  type Reading,
} from "./reviewer-api";
import { VendingCases } from "./vending-cases";

function ReviewerLogin({ onLogin }: { onLogin: (session: Session) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      onLogin(
        await reviewerRequest<Session>("/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(Object.fromEntries(form)),
        }),
      );
    } catch (error) {
      setError(message(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="survey-card" onSubmit={login}>
      <h2>Reviewer sign-in</h2>
      <label>
        Email
        <input
          type="email"
          name="email"
          autoComplete="username"
          maxLength={254}
          required
        />
      </label>
      <label>
        Password
        <input
          type="password"
          name="password"
          autoComplete="current-password"
          maxLength={256}
          required
        />
      </label>
      {error && (
        <p className="survey-error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="survey-primary" disabled={busy}>
        {busy ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}

function ReviewerWorkspace({ session }: { session: Session }) {
  const [tab, setTab] = useState<"observations" | "cases">("observations");
  const [data, setData] = useState<{
    readings: Reading[];
    cases: CaseSummary[];
  } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const request = new AbortController();
    void Promise.all([
      reviewerRequest<Reading[]>("/observations", { signal: request.signal }),
      reviewerRequest<CaseSummary[]>("/cases", { signal: request.signal }),
    ])
      .then(([readings, cases]) => {
        if (!request.signal.aborted) setData({ readings, cases });
      })
      .catch((error) => {
        if (!request.signal.aborted) setError(message(error));
      });
    return () => request.abort();
  }, []);

  if (error)
    return (
      <p className="survey-error" role="alert">
        {error}
      </p>
    );
  if (!data) return <p role="status">Loading reviewer workspace…</p>;
  return (
    <>
      <div className="side" role="group" aria-label="Reviewer workspace">
        <button
          type="button"
          aria-pressed={tab === "observations"}
          onClick={() => setTab("observations")}
        >
          Observations · {data.readings.length}
        </button>
        <button
          type="button"
          aria-pressed={tab === "cases"}
          onClick={() => setTab("cases")}
        >
          Cases · {data.cases.length}
        </button>
        <a href="/allocations">Requests & inventory</a>
      </div>
      <div hidden={tab !== "observations"}>
        <ObservationQueue
          readings={data.readings}
          session={session}
          onSaved={(updated) => {
            setData({
              ...data,
              readings: data.readings.map((row) =>
                row.id === updated.id ? updated : row,
              ),
            });
          }}
        />
      </div>
      <div hidden={tab !== "cases"}>
        <VendingCases
          readings={data.readings}
          initial={data.cases}
          session={session}
        />
      </div>
    </>
  );
}

export function ReviewerAccess({
  children,
}: {
  children: (session: Session) => ReactNode;
}) {
  const [session, setSession] = useState<Session | null>(null);
  const [checking, setChecking] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const request = new AbortController();
    void reviewerRequest<Session>("/session", { signal: request.signal })
      .then((session) => {
        if (!request.signal.aborted) setSession(session);
      })
      .catch((error: unknown) => {
        if (
          !request.signal.aborted &&
          !(error instanceof SurveyApiError && error.status === 401)
        ) {
          setError(message(error));
        }
      })
      .finally(() => {
        if (!request.signal.aborted) setChecking(false);
      });
    return () => request.abort();
  }, []);

  async function signOut() {
    if (!session) return;
    setBusy(true);
    setError("");
    try {
      await reviewerWrite("/logout", session, "POST");
      setSession(null);
    } catch (error) {
      if (error instanceof SurveyApiError && error.status === 401)
        setSession(null);
      else setError(message(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      {checking && <p role="status">Checking reviewer sign-in…</p>}
      {error && (
        <p role="alert" className="survey-error">
          {error}
        </p>
      )}
      {!checking && !session && (
        <ReviewerLogin
          onLogin={(session) => {
            setSession(session);
            setError("");
          }}
        />
      )}
      {session && (
        <>
          <div className="surveyor-bar">
            <span>{session.email}</span>
            <button type="button" onClick={signOut} disabled={busy}>
              Sign out
            </button>
          </div>
          <div key={session.email}>{children(session)}</div>
        </>
      )}
    </>
  );
}

export function ReviewClient() {
  return (
    <ReviewerAccess>
      {(session) => <ReviewerWorkspace session={session} />}
    </ReviewerAccess>
  );
}
