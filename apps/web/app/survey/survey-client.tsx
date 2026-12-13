"use client";

import { useEffect, useState, type FormEvent } from "react";
import { SurveyApiError, surveyRequest, type Session } from "./survey-api";
import { SurveyForm } from "./survey-form";

function SignIn({ onSignIn }: { onSignIn: (session: Session) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function signIn(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const session = await surveyRequest<Session>("/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: fields.get("email"), password: fields.get("password") }),
      });
      onSignIn(session);
    } catch (error) {
      setError(error instanceof SurveyApiError ? error.message : "Could not sign in. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="survey-card" onSubmit={signIn} aria-labelledby="sign-in-heading">
      <h2 id="sign-in-heading">Surveyor sign-in</h2>
      <label>
        Email
        <input type="email" name="email" autoComplete="username" autoCapitalize="none" required maxLength={254} />
      </label>
      <label>
        Password
        <input type="password" name="password" autoComplete="current-password" required maxLength={256} />
      </label>
      {error && <p className="survey-error" role="alert">{error}</p>}
      <button className="survey-primary" type="submit" disabled={busy}>
        {busy ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}

export function SurveyClient() {
  const [session, setSession] = useState<Session | null>(null);
  const [draftOwner, setDraftOwner] = useState<string | null>(null);
  const [checking, setChecking] = useState(true);
  const [signingOut, setSigningOut] = useState(false);
  const [message, setMessage] = useState("");

  function signedIn(next: Session) {
    setSession(next);
    setDraftOwner(next.email);
    setMessage("");
  }

  useEffect(() => {
    const request = new AbortController();
    void surveyRequest<Session>("/session", { signal: request.signal })
      .then((active) => {
        if (!request.signal.aborted) {
          setSession(active);
          setDraftOwner(active.email);
        }
      })
      .catch((error: unknown) => {
        if (!request.signal.aborted && !(error instanceof SurveyApiError && error.status === 401)) {
          setMessage("Could not check your sign-in. You can try signing in below.");
        }
      })
      .finally(() => {
        if (!request.signal.aborted) setChecking(false);
      });
    return () => request.abort();
  }, []);

  function expired() {
    setMessage("Your session expired. Sign in again to retry the same submission.");
    setSession(null);
  }

  async function signOut() {
    if (!session) return;
    setSigningOut(true);
    try {
      await surveyRequest("/logout", {
        method: "POST",
        headers: { "X-CSRF-Token": session.csrf_token },
      });
      setSession(null);
      setDraftOwner(null);
      setMessage("");
    } catch (error) {
      if (error instanceof SurveyApiError && error.status === 401) {
        setSession(null);
        setDraftOwner(null);
        setMessage("");
      } else {
        setMessage("Could not sign out. Try again.");
      }
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <>
      {checking && <p role="status">Checking surveyor sign-in…</p>}
      {message && <p className="survey-error" role="status">{message}</p>}
      {!checking && !session && <SignIn onSignIn={signedIn} />}
      {session && (
        <div className="surveyor-bar">
          <span>{session.email}</span>
          <button type="button" onClick={signOut} disabled={signingOut}>
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
        </div>
      )}
      {draftOwner && (
        <div hidden={!session}>
          <SurveyForm key={draftOwner} session={session} onExpired={expired} />
        </div>
      )}
    </>
  );
}
