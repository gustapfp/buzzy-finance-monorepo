"use client";

import { useRouter } from "next/navigation";
import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { type Access, decide, type GateDecision, type SessionCheck, type SessionUser } from "./routes";

const SessionUserContext = createContext<SessionUser | null>(null);

/** The signed-in person, on a `member` or `welcome` page. Null on public pages. */
export const useSessionUser = () => useContext(SessionUserContext);

const checkSession = async (): Promise<SessionCheck> => {
  try {
    const response = await fetch("/api/v1/user", { credentials: "same-origin", cache: "no-store" });
    if (response.status === 401) return { kind: "signedOut" };
    if (!response.ok) return { kind: "failed" };
    const body = (await response.json()) as { user: SessionUser };
    return { kind: "signedIn", user: body.user };
  } catch {
    return { kind: "failed" };
  }
};

type SessionGateProps = {
  access: Access;
  /** The page's own background, shown alone while the check runs (web-screens.md, SessionGate default 1). */
  tone: "navy" | "light";
  children: ReactNode;
};

type GateState = { kind: "checking" } | { decision: GateDecision; user: SessionUser | null; kind: "decided" };

/**
 * Asks `GET /api/v1/user` once and follows the table of D1: show the page, send the person elsewhere,
 * or, when the check itself fails on a signed-in page, offer to try again.
 */
export function SessionGate({ access, tone, children }: SessionGateProps) {
  const router = useRouter();
  // Kept in a ref so the check runs once per attempt, whatever the router object's identity.
  const routerRef = useRef(router);
  routerRef.current = router;
  const [state, setState] = useState<GateState>({ kind: "checking" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    checkSession().then((check) => {
      if (!active) return;
      const decision = decide(access, check);
      if (decision.kind === "redirect") routerRef.current.replace(decision.to);
      setState({ kind: "decided", decision, user: check.kind === "signedIn" ? check.user : null });
    });
    return () => {
      active = false;
    };
  }, [access, attempt]);

  const retry = useCallback(() => {
    setState({ kind: "checking" });
    setAttempt((n) => n + 1);
  }, []);

  if (state.kind === "decided" && state.decision.kind === "show") {
    return <SessionUserContext.Provider value={state.user}>{children}</SessionUserContext.Provider>;
  }

  const background = tone === "navy" ? "bg-navy-pressed" : "bg-background";
  if (state.kind === "decided" && state.decision.kind === "retry") {
    return <GateRetry className={background} tone={tone} onRetry={retry} />;
  }
  return <div className={cn("min-h-dvh", background)} aria-busy="true" />;
}

function GateRetry({ className, tone, onRetry }: { className: string; tone: "navy" | "light"; onRetry: () => void }) {
  const { t } = useTranslation("common");
  return (
    <main className={cn("grid min-h-dvh place-items-center px-4", className)}>
      <div role="alert" className="flex max-w-[36ch] flex-col items-start gap-4">
        <h1 className={cn("type-section", tone === "navy" ? "text-on-navy" : "text-ink")}>{t("gate.failedTitle")}</h1>
        <p className={tone === "navy" ? "text-on-navy-muted" : "text-text"}>{t("gate.failedBody")}</p>
        <Button variant={tone === "navy" ? "inverse" : "default"} onClick={onRetry}>
          {t("gate.retry")}
        </Button>
      </div>
    </main>
  );
}
