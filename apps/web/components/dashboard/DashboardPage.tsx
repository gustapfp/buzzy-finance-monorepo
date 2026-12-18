"use client";

import {
  CircleUser,
  Egg,
  House,
  Landmark,
  ListChecks,
  LogOut,
  PieChart,
  PiggyBank,
  ReceiptText,
  Target,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

import { Axolotl } from "../shared/Mascot/Axolotl";
import { useSessionUser } from "../shared/SessionGate/SessionGate";
import { ROUTES } from "../shared/SessionGate/routes";
import { Wordmark } from "../shared/Wordmark/Wordmark";

type NavKey = "home" | "statement" | "goals" | "budget" | "profile";
type NextItem = { title: string; body: string };

/** DESING.md §6 Navigation. Only Início exists today; the other tabs show "Em breve" and lead nowhere. */
const NAV: { key: NavKey; icon: LucideIcon; href?: string }[] = [
  { key: "home", icon: House, href: "/inicio" },
  { key: "statement", icon: ReceiptText },
  { key: "goals", icon: Target },
  { key: "budget", icon: PiggyBank },
  { key: "profile", icon: CircleUser },
];

const NEXT_ICONS: LucideIcon[] = [Landmark, ListChecks, PieChart, Egg];

const todayLabel = (language: string) => {
  const text = new Intl.DateTimeFormat(language === "en" ? "en-US" : "pt-BR", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "America/Sao_Paulo",
  }).format(new Date());
  return text.charAt(0).toUpperCase() + text.slice(1);
};

/**
 * Início, the dashboard shell: side menu on laptop and desktop, bottom tabs on mobile (DESING.md §9).
 * The content is a "coming soon" state until the first slices land. The session gate on its route decides who gets here.
 */
export function DashboardPage() {
  const { t, i18n } = useTranslation("common");
  const router = useRouter();
  const user = useSessionUser();
  const [signingOut, setSigningOut] = useState(false);
  const next = t("dashboard.next.items", { returnObjects: true }) as NextItem[];

  const signOut = async () => {
    setSigningOut(true);
    try {
      await fetch("/api/v1/session/logout", { method: "DELETE", credentials: "same-origin" });
    } finally {
      router.replace(ROUTES.login);
    }
  };

  const greeting = user ? t("dashboard.greeting", { name: user.username }) : t("dashboard.greetingFallback");

  return (
    <div className="min-h-dvh bg-background md:grid md:grid-cols-[240px_1fr]">
      {/* Laptop and desktop: side menu on surface. */}
      <aside className="sticky top-0 hidden h-dvh flex-col border-r bg-surface px-4 py-6 md:flex">
        <Wordmark className="px-3" />
        <nav aria-label={t("dashboard.navLabel")} className="mt-8">
          <ul className="flex flex-col gap-1">
            {NAV.map(({ key, icon: Icon, href }) => (
              <li key={key}>
                {href ? (
                  <Link
                    href={href}
                    aria-current="page"
                    className="flex h-11 items-center gap-3 rounded-full bg-accent px-4 font-semibold text-accent-foreground"
                  >
                    <Icon className="size-5" aria-hidden />
                    {t(`dashboard.nav.${key}`)}
                  </Link>
                ) : (
                  <span aria-disabled className="flex h-11 items-center justify-between gap-2 px-4 text-text-muted">
                    <span className="flex items-center gap-3">
                      <Icon className="size-5" aria-hidden />
                      {t(`dashboard.nav.${key}`)}
                    </span>
                    <span className="type-label text-[11px] whitespace-nowrap">{t("dashboard.soon")}</span>
                  </span>
                )}
              </li>
            ))}
          </ul>
        </nav>
        <div className="mt-auto flex flex-col gap-3 border-t px-3 pt-4">
          <div className="min-w-0">
            <p className="type-body-strong truncate">{user?.username ?? " "}</p>
            <p className="type-caption truncate text-text-muted">{user?.email ?? " "}</p>
          </div>
          <Button variant="secondary" size="sm" onClick={signOut} disabled={signingOut} className="self-start">
            <LogOut aria-hidden />
            {t(signingOut ? "dashboard.signingOut" : "dashboard.signOut")}
          </Button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-col">
        {/* Mobile: top bar. */}
        <header className="flex h-14 items-center justify-between px-4 md:hidden">
          <Wordmark />
          <Button
            variant="ghost"
            size="icon"
            onClick={signOut}
            disabled={signingOut}
            aria-label={t(signingOut ? "dashboard.signingOut" : "dashboard.signOut")}
          >
            <LogOut aria-hidden />
          </Button>
        </header>

        <main className="mx-auto w-full max-w-[1200px] px-4 pt-2 pb-28 md:px-8 md:pt-10 md:pb-12">
          <p className="type-caption text-text-muted">{todayLabel(i18n.language)}</p>
          <h1 className="type-title mt-1">{greeting}</h1>

          <div className="mt-6 grid items-start gap-4 md:mt-8 md:gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
            <Card className="gap-0 overflow-hidden p-0 md:p-0">
              <div className="flex flex-col gap-5 p-5 sm:flex-row sm:items-center sm:gap-8 md:p-8">
                <Axolotl pose="wave" label={t("dashboard.mascotLabel")} className="w-28 shrink-0 md:w-40" />
                <div className="flex flex-col items-start gap-3">
                  <Badge variant="accent">
                    <span className="size-2 rounded-full bg-sky" aria-hidden />
                    {t("dashboard.soon")}
                  </Badge>
                  <h2 className="type-section">{t("dashboard.comingSoon.title")}</h2>
                  <p className="max-w-[52ch] text-text">{t("dashboard.comingSoon.body")}</p>
                </div>
              </div>
            </Card>

            <Card className="gap-4">
              <h2 className="type-section">{t("dashboard.next.title")}</h2>
              <ul>
                {next.map((item, index) => {
                  const Icon = NEXT_ICONS[index] ?? Egg;
                  return (
                    <li key={item.title} className="flex items-start gap-3 border-t py-3 first:border-t-0 first:pt-0">
                      <span className="grid size-11 shrink-0 place-items-center rounded-tile bg-accent text-accent-foreground">
                        <Icon className="size-5" aria-hidden />
                      </span>
                      <span>
                        <span className="type-body-strong block">{item.title}</span>
                        <span className="type-caption block text-text-muted">{item.body}</span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </Card>
          </div>
        </main>
      </div>

      {/* Mobile: bottom tabs. */}
      <nav
        aria-label={t("dashboard.navLabel")}
        className="fixed inset-x-0 bottom-0 border-t bg-surface pb-[env(safe-area-inset-bottom)] shadow-[0_4px_16px_rgba(24,27,32,0.06)] md:hidden"
      >
        <ul className="grid h-16 grid-cols-5">
          {NAV.map(({ key, icon: Icon, href }) => {
            const content = (
              <>
                <Icon className="size-6" aria-hidden />
                <span className="text-[11px] leading-[14px] font-semibold">{t(`dashboard.nav.${key}`)}</span>
              </>
            );
            const base = "flex h-full flex-col items-center justify-center gap-1";
            return (
              <li key={key}>
                {href ? (
                  <Link href={href} aria-current="page" className={cn(base, "text-primary")}>
                    {content}
                  </Link>
                ) : (
                  <span aria-disabled title={t("dashboard.soon")} className={cn(base, "text-text-muted opacity-60")}>
                    {content}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
