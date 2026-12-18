import type { Metadata } from "next";
import Link from "next/link";
import AuthCard from "@/components/AuthCard";
import { safeNext } from "@/lib/routing";

export const metadata: Metadata = {
  title: "Sign in",
};

/**
 * Signing in, as a plain form. It used to send everybody to TALK's screen,
 * which made talking to her the only way into the app; it no longer does
 * (2026-12-18). TALK is offered underneath for anybody who would rather
 * begin with her.
 *
 * `next` is where they were heading — a provider they tapped, a page that
 * needed an account — and they go back there once signed in.
 *
 * Next 16: `searchParams` is a Promise and has to be awaited.
 */
export default async function SignInPage(props: PageProps<"/sign-in">) {
  const { next } = await props.searchParams;
  const back = safeNext(typeof next === "string" ? next : null);

  return (
    <div className="w-full max-w-[440px]">
      <AuthCard mode="sign-in" next={back} />
      <BeginWithTalk />
    </div>
  );
}

function BeginWithTalk() {
  return (
    <p className="mt-6 text-center text-[13px] leading-relaxed text-[var(--muted)]">
      Rather talk it through first?{" "}
      <Link href="/talk" className="font-medium text-[var(--foreground)] underline underline-offset-4">
        Begin with TALK
      </Link>
    </p>
  );
}
