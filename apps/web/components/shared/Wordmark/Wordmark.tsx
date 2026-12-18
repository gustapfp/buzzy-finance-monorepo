"use client";

import Link from "next/link";
import { useTranslation } from "react-i18next";

import { cn } from "@/lib/utils";

/** Text logo until a real one exists: "buzzy" in Figtree 600. Navy on light screens, white on navy. */
export function Wordmark({ tone = "navy", className }: { tone?: "navy" | "on-navy"; className?: string }) {
  const { t } = useTranslation("common");
  return (
    <Link
      href="/"
      aria-label={t("brand.home")}
      className={cn(
        "inline-flex min-h-11 items-center rounded-sm text-[26px] leading-none font-semibold tracking-[-1px]",
        tone === "navy" ? "text-navy" : "text-on-navy",
        className,
      )}
    >
      buzzy
    </Link>
  );
}
