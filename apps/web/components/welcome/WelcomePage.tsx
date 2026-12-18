"use client";

import { useRouter } from "next/navigation";
import { type FormEvent, useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";

import { Axolotl } from "../shared/Mascot/Axolotl";
import { useSessionUser } from "../shared/SessionGate/SessionGate";
import { ROUTES } from "../shared/SessionGate/routes";
import { Wordmark } from "../shared/Wordmark/Wordmark";

/** `users.username` holds at most 30 characters; the API checks length only (1 to 30). */
export const USERNAME_MAX_LENGTH = 30;

type FieldError = "welcome.errors.required" | "welcome.errors.tooLong" | "welcome.errors.taken";
type Status = "idle" | "saving" | "leaving";

const validate = (username: string): FieldError | undefined => {
  if (!username) return "welcome.errors.required";
  if (username.length > USERNAME_MAX_LENGTH) return "welcome.errors.tooLong";
  return undefined;
};

/**
 * Boas-vindas: a first Google sign-in keeps or changes its generated username, once (web-screens.md,
 * UsernameConfirmationScreen). The session gate only lets an unconfirmed person in.
 */
export function WelcomePage() {
  const { t } = useTranslation("common");
  const router = useRouter();
  const user = useSessionUser();
  const ids = { field: useId(), hint: useId(), error: useId() };

  const [username, setUsername] = useState(user?.username ?? "");
  const [fieldError, setFieldError] = useState<FieldError | undefined>();
  const [formError, setFormError] = useState(false);
  const [status, setStatus] = useState<Status>("idle");

  const value = username.trim();
  const tooLong = value.length > USERNAME_MAX_LENGTH;

  const leave = (to: string) => {
    setStatus("leaving");
    router.replace(to);
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(false);
    const found = validate(value);
    setFieldError(found);
    if (found) {
      document.getElementById(ids.field)?.focus();
      return;
    }

    setStatus("saving");
    try {
      const response = await fetch("/api/v1/user", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ username: value }),
      });
      // 409: already confirmed, from another tab. Either way Início is where the person belongs now.
      if (response.ok || response.status === 409) return leave(ROUTES.home);
      if (response.status === 401) return leave(ROUTES.login);
      if (response.status === 422) {
        setFieldError("welcome.errors.taken");
        document.getElementById(ids.field)?.focus();
      } else {
        setFormError(true);
      }
    } catch {
      setFormError(true);
    }
    setStatus("idle");
  };

  const signOut = async () => {
    setStatus("leaving");
    try {
      await fetch("/api/v1/session/logout", { method: "DELETE", credentials: "same-origin" });
    } finally {
      router.replace(ROUTES.login);
    }
  };

  const busy = status !== "idle";
  const describedBy = fieldError ? ids.error : ids.hint;

  return (
    <div className="flex min-h-dvh flex-col bg-navy-pressed">
      <header className="mx-auto flex h-[72px] w-full max-w-[1200px] items-center px-4 md:px-8">
        <Wordmark tone="on-navy" />
      </header>

      {/* Layout from the validated canvas page "Boas-vindas (nome de usuário)": 64px between columns at 1280, 96px at 1440. */}
      <main className="mx-auto grid w-full max-w-[1200px] flex-1 content-start gap-8 px-4 pt-4 pb-12 md:grid-cols-[1fr_440px] md:content-center md:gap-16 md:px-8 md:pb-16 min-[1440px]:gap-24">
        <div className="rise">
          <Badge className="bg-on-navy/12 text-on-navy">{t("welcome.eyebrow")}</Badge>
          <h1 className="type-title mt-3 max-w-[13ch] text-on-navy md:mt-5 md:text-[48px] md:leading-[52px] md:tracking-[-1.2px]">
            {t("welcome.title")}
          </h1>
          <p className="mt-3 max-w-[38ch] text-on-navy-muted md:mt-5">{t("welcome.lead")}</p>
        </div>

        <div className="rise [animation-delay:80ms]">
          {/* Waist-up and waving, standing behind the card, as on the landing: a hello, once. */}
          <div className="mr-6 ml-auto w-[152px] md:w-[200px]">
            <Axolotl pose="rise" label={t("welcome.mascotLabel")} className="block w-full" />
          </div>
          <Card className="p-5 pt-6 md:p-8">
            <form noValidate onSubmit={onSubmit} aria-busy={status === "saving"} className="flex flex-col gap-5">
              <div aria-live="assertive" className="empty:hidden">
                {formError && <Alert variant="destructive">{t("welcome.errors.unexpected")}</Alert>}
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor={ids.field}>{t("welcome.field")}</Label>
                <Input
                  id={ids.field}
                  name="username"
                  autoComplete="username"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={username}
                  onChange={(event) => {
                    setUsername(event.target.value);
                    if (fieldError) setFieldError(undefined);
                  }}
                  aria-invalid={Boolean(fieldError)}
                  aria-describedby={describedBy}
                />
                {/* The error takes the hint's place; the counter stays. */}
                <div className="type-caption flex items-baseline justify-between gap-4">
                  {fieldError ? (
                    <p id={ids.error} className="text-destructive">
                      {t(fieldError, { max: USERNAME_MAX_LENGTH })}
                    </p>
                  ) : (
                    <p id={ids.hint} className="text-text-muted">
                      {t("welcome.hint")}
                    </p>
                  )}
                  <p
                    aria-hidden
                    className={cn("tabular shrink-0", tooLong ? "font-semibold text-destructive" : "text-text-muted")}
                  >
                    {value.length}/{USERNAME_MAX_LENGTH}
                  </p>
                </div>
              </div>

              {/* Where the name shows up: the greeting at the top of Início. */}
              <div className="flex items-center justify-between gap-4 rounded-[12px] bg-accent px-4 py-3">
                <p className="type-caption text-accent-foreground">{t("welcome.preview")}</p>
                <p className="type-body-strong min-w-0 truncate text-accent-foreground">
                  {t("dashboard.greeting", { name: value && !tooLong ? value : "…" })}
                </p>
              </div>

              <Button type="submit" disabled={busy} className="mt-1 w-full">
                {t(status === "saving" ? "welcome.saving" : "welcome.submit")}
              </Button>
            </form>
          </Card>
          <p className="type-caption mt-3 flex flex-wrap items-center gap-x-1 px-1 text-on-navy-muted">
            <span>{t("welcome.signedInAs", { email: user?.email ?? "" })}</span>
            <Button
              type="button"
              variant="link"
              size="inline"
              onClick={signOut}
              disabled={busy}
              className="type-caption px-1 font-semibold text-on-navy"
            >
              {t("welcome.notYou")}
            </Button>
          </p>
        </div>
      </main>
    </div>
  );
}
