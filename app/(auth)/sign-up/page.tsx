import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import AuthCard from "@/components/AuthCard";
import { safeNext } from "@/lib/routing";

export const metadata: Metadata = {
  title: "Create your account",
};

/**
 * Creating a patient account, as a plain form. Nobody has to talk to TALK
 * to get one (2026-12-18): once it is made they go back where they were
 * heading, or to their dashboard, which offers both ways to begin — choose
 * a provider yourself, or talk to TALK first.
 *
 * A provider applying to join is the exception: their account is made on
 * /apply, beside everything they need to know about applying.
 * `?role=provider` is still honoured — old links say it — by sending them
 * there.
 *
 * Next 16: `searchParams` is a Promise and has to be awaited.
 */
export default async function SignUpPage(props: PageProps<"/sign-up">) {
  const { role, next } = await props.searchParams;
  if (role === "provider") redirect("/apply");
  const back = safeNext(typeof next === "string" ? next : null);

  return (
    <div className="w-full max-w-[440px]">
      <AuthCard mode="sign-up" next={back} />
      <p className="mt-6 text-center text-[13px] leading-relaxed text-[var(--muted)]">
        Rather talk it through first?{" "}
        <Link href="/talk" className="font-medium text-[var(--foreground)] underline underline-offset-4">
          Begin with TALK
        </Link>
      </p>
    </div>
  );
}
