"use client";

import { Eye, EyeOff } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { type FormEvent, useId, useState } from "react";
import { useTranslation } from "react-i18next";

import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { GoogleMark } from "../shared/GoogleMark/GoogleMark";
import { Axolotl } from "../shared/Mascot/Axolotl";
import { Wordmark } from "../shared/Wordmark/Wordmark";

/** Where a signed-in person lands: Início, the dashboard. The session gate there takes an unconfirmed username on to Boas-vindas. */
export const AFTER_LOGIN_PATH = "/inicio";

/** Google sign-in starts here, as a whole-page navigation: never `fetch` it, or the browser cannot follow the redirect to Google. */
export const GOOGLE_LOGIN_PATH = "/api/v1/session/login/google";

/** The refusal codes the API puts on `/login?error=`. Anything else reads as `try_again`. */
const GOOGLE_REFUSALS = ["access_denied", "email_not_verified", "account_conflict", "not_invited", "try_again"];

const googleRefusalMessage = (code: string | null) =>
  code === null ? null : `login.google.errors.${GOOGLE_REFUSALS.includes(code) ? code : "try_again"}`;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

type FieldErrors = { email?: string; password?: string };
type Status = "idle" | "submitting";

const validate = (email: string, password: string): FieldErrors => {
  const errors: FieldErrors = {};
  if (!email.trim()) errors.email = "login.errors.emailRequired";
  else if (!EMAIL_PATTERN.test(email.trim())) errors.email = "login.errors.emailInvalid";
  if (!password) errors.password = "login.errors.passwordRequired";
  return errors;
};

export function LoginPage() {
  const { t } = useTranslation("common");
  const router = useRouter();
  const searchParams = useSearchParams();
  const ids = { email: useId(), password: useId(), emailError: useId(), passwordError: useId() };

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  // Set on submit; typing in a field clears that field's error until the next submit.
  const [errors, setErrors] = useState<FieldErrors>({});
  const [status, setStatus] = useState<Status>("idle");
  // A Google refusal arrives as `?error=<code>` and shows in the same place as a password error.
  const [formError, setFormError] = useState<string | null>(() => googleRefusalMessage(searchParams.get("error")));
  const submitting = status === "submitting";

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFormError(null);
    const found = validate(email, password);
    setErrors(found);
    if (found.email || found.password) {
      document.getElementById(found.email ? ids.email : ids.password)?.focus();
      return;
    }

    setStatus("submitting");
    try {
      const response = await fetch("/api/v1/session/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ email: email.trim(), password }),
      });
      if (response.ok) {
        router.push(AFTER_LOGIN_PATH);
        return;
      }
      setFormError(response.status === 401 ? "login.errors.credentials" : "login.errors.unexpected");
    } catch {
      setFormError("login.errors.unexpected");
    }
    setStatus("idle");
  };

  return (
    <div className="flex min-h-dvh flex-col bg-navy-pressed">
      <header className="mx-auto flex h-[72px] w-full max-w-[1200px] items-center px-4 md:px-8">
        <Wordmark tone="on-navy" />
      </header>

      <main className="mx-auto grid w-full max-w-[1200px] flex-1 content-start gap-8 px-4 pt-4 pb-12 md:grid-cols-[1fr_440px] md:content-center md:items-center md:gap-16 md:px-8 md:pt-0 md:pb-16 lg:gap-24">
        <div className="rise md:pt-16">
          <h1 className="type-title max-w-[13ch] text-balance text-on-navy md:text-[48px] md:leading-[52px] md:tracking-[-1.2px]">
            {t("login.title")}
          </h1>
          <p className="mt-3 max-w-[36ch] text-on-navy-muted md:mt-5">{t("login.lead")}</p>
        </div>

        <div className="rise [animation-delay:80ms]">
          {/* The axolotl peeks over the card's top edge; its paws (the last 1/14 of the drawing) hang onto it. */}
          <div className="relative z-10 ml-6 w-[132px] md:w-[192px]">
            <Axolotl pose="peek" label={t("login.mascotLabel")} className="block w-full" />
          </div>
          <Card className="-mt-[9.5px] p-5 pt-8 md:-mt-[14px] md:p-8 md:pt-10">
            <form noValidate onSubmit={onSubmit} aria-busy={submitting} className="flex flex-col gap-5">
              <div aria-live="assertive" className="empty:hidden">
                {formError && (
                  <Alert variant="destructive" className="tracking-normal">
                    {t(formError)}
                  </Alert>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor={ids.email}>{t("login.email")}</Label>
                <Input
                  id={ids.email}
                  name="email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={email}
                  onChange={(event) => {
                    setEmail(event.target.value);
                    setErrors(({ password }) => ({ password }));
                  }}
                  disabled={submitting}
                  aria-invalid={Boolean(errors.email)}
                  aria-describedby={errors.email ? ids.emailError : undefined}
                  className="disabled:cursor-default disabled:opacity-100"
                />
                {errors.email && (
                  <p id={ids.emailError} className="type-caption text-destructive">
                    {t(errors.email)}
                  </p>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <Label htmlFor={ids.password}>{t("login.password")}</Label>
                <div className="relative">
                  <Input
                    id={ids.password}
                    name="password"
                    type={showPassword ? "text" : "password"}
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => {
                      setPassword(event.target.value);
                      setErrors(({ email }) => ({ email }));
                    }}
                    disabled={submitting}
                    aria-invalid={Boolean(errors.password)}
                    aria-describedby={errors.password ? ids.passwordError : undefined}
                    className="pr-14 disabled:cursor-default disabled:opacity-100"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => setShowPassword((shown) => !shown)}
                    aria-label={t(showPassword ? "login.hidePassword" : "login.showPassword")}
                    aria-pressed={showPassword}
                    className="absolute top-0.5 right-0.5"
                  >
                    {showPassword ? <EyeOff strokeWidth={1.8} /> : <Eye strokeWidth={1.8} />}
                  </Button>
                </div>
                {errors.password && (
                  <p id={ids.passwordError} className="type-caption text-destructive">
                    {t(errors.password)}
                  </p>
                )}
              </div>

              <Button type="submit" disabled={submitting} className="mt-3 w-full">
                {t(submitting ? "login.submitting" : "login.submit")}
              </Button>

              <div className="type-caption flex items-center gap-3 text-text-muted" aria-hidden>
                <span className="h-px flex-1 bg-line" />
                {t("login.or")}
                <span className="h-px flex-1 bg-line" />
              </div>

              {/* A plain link, not next/link and not fetch: the browser must leave for the API, then Google.
                  While the password sign-in is on its way it becomes a disabled button, as the canvas draws it. */}
              {submitting ? (
                <Button type="button" variant="outline" disabled className="w-full gap-3">
                  <GoogleMark />
                  {t("login.google.submit")}
                </Button>
              ) : (
                <Button asChild variant="outline" className="w-full gap-3">
                  <a href={GOOGLE_LOGIN_PATH}>
                    <GoogleMark />
                    {t("login.google.submit")}
                  </a>
                </Button>
              )}
            </form>
          </Card>
          <p className="type-caption mt-4 px-1 text-on-navy-muted">{t("login.noAccount")}</p>
        </div>
      </main>
    </div>
  );
}
