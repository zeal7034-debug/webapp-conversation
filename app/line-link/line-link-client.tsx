"use client";

import { useEffect, useState } from "react";

declare global {
  interface Window {
    liff?: {
      init: (config: { liffId: string }) => Promise<void>;
      isLoggedIn: () => boolean;
      login: (config?: { redirectUri?: string }) => void;
      getIDToken: () => string | null;
    };
  }
}

type State = "loading" | "ready" | "error";

const LIFF_SCRIPT = "https://static.line-scdn.net/liff/edge/2/sdk.js";

export default function LineLinkClient() {
  const [state, setState] = useState<State>("loading");
  const [message, setMessage] = useState("LINEアカウントを確認しています…");

  useEffect(() => {
    let cancelled = false;

    const start = async () => {
      const liffId = process.env.NEXT_PUBLIC_LINE_LIFF_ID;
      if (!liffId) {
        setState("error");
        setMessage("LINE連携の設定がまだ完了していません。");
        return;
      }

      try {
        if (!window.liff) {
          await new Promise<void>((resolve, reject) => {
            const existing = document.querySelector<HTMLScriptElement>(`script[src="${LIFF_SCRIPT}"]`);
            if (existing) {
              existing.addEventListener("load", () => resolve(), { once: true });
              existing.addEventListener("error", () => reject(new Error("LIFF SDK load failed")), { once: true });
              return;
            }
            const script = document.createElement("script");
            script.src = LIFF_SCRIPT;
            script.async = true;
            script.onload = () => resolve();
            script.onerror = () => reject(new Error("LIFF SDK load failed"));
            document.head.appendChild(script);
          });
        }

        if (!window.liff)
          throw new Error("LIFF SDK is unavailable");

        await window.liff.init({ liffId });
        if (!window.liff.isLoggedIn()) {
          window.liff.login({ redirectUri: window.location.href });
          return;
        }

        const idToken = window.liff.getIDToken();
        if (!idToken)
          throw new Error("LINE ID token is unavailable");

        const response = await fetch("/api/line/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idToken }),
          cache: "no-store",
        });

        if (!response.ok)
          throw new Error("LINE account verification failed");

        if (!cancelled) {
          setState("ready");
          setMessage("LINEアカウントの確認が完了しました。この画面を閉じてください。");
        }
      }
      catch {
        if (!cancelled) {
          setState("error");
          setMessage("LINE連携を完了できませんでした。設定を確認して、もう一度お試しください。");
        }
      }
    };

    void start();
    return () => { cancelled = true; };
  }, []);

  return (
    <main style={{ minHeight: "100vh", display: "grid", placeItems: "center", padding: 24, background: "#faf8f5", color: "#3d3540" }}>
      <section style={{ maxWidth: 420, textAlign: "center", fontFamily: "sans-serif", lineHeight: 1.8 }}>
        <h1 style={{ fontSize: 24, marginBottom: 16 }}>月の書架｜セラ</h1>
        <p role="status">{message}</p>
        {state === "loading" && <p aria-label="読み込み中">…</p>}
      </section>
    </main>
  );
}
