"use client";

import { useEffect } from "react";

// A page opened before a new deploy can call server code that no longer exists.
// A full reload picks up the new version, so do that once automatically.
const STALE = /server action|failed to find|chunk|loading css|dynamically imported module|deployment/i;

export default function ErrorPage({ error }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    console.error(error);
    let last = 0;
    try { last = Number(sessionStorage.getItem("auto-reload") ?? 0); } catch {}
    if (STALE.test(`${error.name} ${error.message}`) && Date.now() - last > 60_000) {
      try { sessionStorage.setItem("auto-reload", String(Date.now())); } catch {}
      window.location.reload();
    }
  }, [error]);

  return (
    <main className="login">
      <div className="box">
        <h1>Something went wrong</h1>
        {error.digest && <p className="faint small">Ref {error.digest}</p>}
        <div style={{ display: "flex", gap: 8, justifyContent: "center" }}>
          <button className="btn primary" onClick={() => window.location.reload()}>Reload</button>
          <a className="btn" href="/">Summary</a>
        </div>
      </div>
    </main>
  );
}
