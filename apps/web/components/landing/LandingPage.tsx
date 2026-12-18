"use client";

import Link from "next/link";
import { useTranslation } from "react-i18next";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";

import { Axolotl } from "../shared/Mascot/Axolotl";
import { Wordmark } from "../shared/Wordmark/Wordmark";

type PreviewRow = { name: string; category: string; amount: string };

const container = "mx-auto w-full max-w-[1200px] px-4 md:px-8";
const EGG_PERCENT = 62;

/**
 * Minimal landing: one screen on navy, the same language as the login page.
 * Copy and one action on the left; on the right the axolotl peeks over a still of the app.
 */
export function LandingPage() {
  const { t } = useTranslation("common");
  const rows = t("landing.preview.rows", { returnObjects: true }) as PreviewRow[];
  const trust = t("landing.trust", { returnObjects: true }) as string[];

  return (
    <div className="flex min-h-dvh flex-col bg-navy-pressed text-on-navy">
      <header className={`${container} flex h-[72px] items-center justify-between`}>
        <Wordmark tone="on-navy" />
        <Button asChild variant="link" size="inline" className="text-on-navy">
          <Link href="/login">{t("landing.signIn")}</Link>
        </Button>
      </header>

      <main
        className={`${container} grid flex-1 content-start gap-10 pt-4 pb-12 md:grid-cols-[1fr_440px] md:content-center md:items-center md:gap-16 md:pt-6 lg:gap-24`}
      >
        <div className="flex flex-col items-start gap-5">
          <Badge className="rise bg-on-navy/12 text-on-navy">{t("landing.inviteOnly")}</Badge>
          <h1 className="rise type-title max-w-[13ch] [animation-delay:60ms] md:text-[48px] md:leading-[52px] md:tracking-[-1.2px]">
            {t("landing.title")}
          </h1>
          <p className="rise max-w-[40ch] text-on-navy-muted [animation-delay:120ms]">{t("landing.lead")}</p>
          <div className="rise mt-2 flex flex-col items-start gap-3 [animation-delay:180ms] sm:flex-row sm:items-center sm:gap-5">
            <Button asChild variant="inverse" className="min-w-40">
              <Link href="/login">{t("landing.signIn")}</Link>
            </Button>
            <p className="type-caption text-on-navy-muted">{t("landing.inviteNote")}</p>
          </div>
        </div>

        <div className="rise [animation-delay:120ms]">
          {/* Waist-up and waving, standing behind the card: the drawing's flat bottom edge is the card's top edge. */}
          <div className="mr-4 ml-auto w-[168px] md:mr-6 md:w-[228px]">
            <Axolotl pose="rise" label={t("landing.mascotLabel")} className="block w-full" />
          </div>
          <Card
            role="img"
            aria-label={t("landing.preview.label")}
            className="gap-4 p-5 pt-6 text-card-foreground md:px-8 md:pt-8 md:pb-7"
          >
            <CardHeader aria-hidden>
              <CardTitle>{t("landing.preview.queue")}</CardTitle>
              <Badge variant="accent">
                <span className="size-2 rounded-full bg-sky" />
                {t("landing.preview.new")}
              </Badge>
            </CardHeader>
            <CardContent aria-hidden>
              <ul>
                {rows.map((row) => (
                  <li key={row.name} className="flex items-center gap-3 border-t py-3 first:border-t-0 first:pt-0">
                    <span className="type-body-strong grid size-11 shrink-0 place-items-center rounded-tile bg-accent text-accent-foreground">
                      {row.category.charAt(0)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="type-body-strong block truncate">{row.name}</span>
                      <span className="type-caption block text-muted-foreground">
                        {t("landing.preview.suggestion", { category: row.category })}
                      </span>
                    </span>
                    <span className="type-body-strong tabular shrink-0">{row.amount}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
            <CardContent aria-hidden className="flex flex-col gap-2.5 border-t pt-4">
              <div className="flex items-baseline justify-between gap-4">
                <p className="type-body-strong">{t("landing.preview.egg")}</p>
                <p className="type-body-strong tabular text-primary">{EGG_PERCENT}%</p>
              </div>
              <Progress value={EGG_PERCENT} />
              <CardDescription className="tabular">{t("landing.preview.eggProgress")}</CardDescription>
            </CardContent>
          </Card>
          <p className="type-caption mt-3 px-1 text-on-navy-muted">{t("landing.preview.sample")}</p>
        </div>
      </main>

      <footer className="border-t border-on-navy/16">
        <div
          className={`${container} type-caption flex flex-col gap-4 py-5 text-on-navy-muted md:flex-row md:items-center md:justify-between md:gap-6`}
        >
          <ul className="flex flex-col gap-2 md:flex-row md:flex-wrap md:gap-6">
            {trust.map((item) => (
              <li key={item} className="flex items-center gap-2">
                <span className="size-1.5 shrink-0 rounded-full bg-sky" aria-hidden />
                {item}
              </li>
            ))}
          </ul>
          <p>{t("landing.footer")}</p>
        </div>
      </footer>
    </div>
  );
}
