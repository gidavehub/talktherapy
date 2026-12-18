"use client";

import Link from "next/link";
import { voice } from "@/lib/audio/lines";
import { useMemo, useState } from "react";
import { motion } from "motion/react";
import { SPRING_SOFT } from "@/components/motion/primitives";
import { useAuth } from "@/components/AuthProvider";
import ProviderCard, { ProviderCardSkeleton } from "@/components/providers/ProviderCard";
import Button from "@/components/ui/Button";
import { Alert, EmptyState, Pill } from "@/components/ui/Feedback";
import { PageBar } from "@/components/ui/AppShell";
import SearchField from "@/components/ui/SearchField";
import GuardianConsentModal from "@/components/therapy/GuardianConsentModal";
import { IconPeople } from "@/components/ui/icons";
import { SERVICE_LABELS, SPECIALIZATION_LABELS, intakeChips, type Specialization } from "@/lib/matching";
import { LOCALE_LABELS } from "@/lib/models";
import { useMatches } from "@/lib/useMatches";
import { useReadAloud } from "@/lib/useReadAloud";
import { useOpenProvider } from "@/lib/useOpenProvider";

/**
 * Providers for you.
 *
 * Where onboarding ends: Talk has learned what someone needs, and this is who
 * fits — ranked, each card saying why. Also where "View all" on the dashboard
 * leads. Everyone available is listed; the ones that fit come first.
 */
export default function ProvidersForYouPage() {
  const { profile } = useAuth();
  const intake = profile?.intake ?? null;
  /** Has had the first conversation with TALK. Nobody has to: without it this is every verified provider. */
  const talked = Boolean(profile?.onboarded);
  const { matches, error, loading } = useMatches(intake);
  // Every provider can read itself out, in whatever language they chose when
  // they talked to Talk.
  const { read, speakingId } = useReadAloud(intake?.language);
  const { open: openProvider, guardian } = useOpenProvider();
  const [welcome] = useState(
    () => typeof window !== "undefined" && new URLSearchParams(window.location.search).has("welcome"),
  );

  // The search in the pinned bar: by name, what they do, what they help
  // with, the languages they speak, or where they are.
  const [query, setQuery] = useState("");
  const shown = useMemo(() => {
    const term = query.trim().toLowerCase();
    if (!term || !matches) return matches;
    return matches.filter(({ profile: p }) =>
      [
        p.displayName,
        p.headline,
        p.location ?? "",
        ...p.services.map((x) => SERVICE_LABELS[x]),
        ...p.specializations.map((x) => SPECIALIZATION_LABELS[x as Specialization] ?? x),
        ...p.languages.map((l) => LOCALE_LABELS[l]),
      ]
        .join(" ")
        .toLowerCase()
        .includes(term),
    );
  }, [matches, query]);

  const chips = intakeChips(intake);
  const name = intake?.preferredName ?? profile?.displayName?.split(" ")[0] ?? null;

  return (
    <div className="space-y-8">
      <PageBar>
        <span className="font-display hidden shrink-0 text-[20px] font-medium sm:block">Providers for you</span>
        <SearchField value={query} onChange={setQuery} placeholder="Search by name, specialty or language" />
      </PageBar>

      <motion.div initial={{ y: 16, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={SPRING_SOFT}>
        <p className="eyebrow">For you</p>
        <h1 className="mt-2 font-display text-[30px] md:text-[40px] leading-[1.08] font-medium">
          {!talked
            ? "Choose who you would like to see."
            : welcome && name
              ? `${name}, these people fit you.`
              : "People who fit you."}
        </h1>

        {talked && chips.length ? (
          <div className="mt-5 flex flex-wrap items-center gap-2">
            {chips.map((c) => (
              <Pill key={c}>{c}</Pill>
            ))}
            <Link
              href="/talk?intake"
            onClick={() => voice.unlock()}
              className="ml-1 text-[13.5px] font-medium text-[var(--accent)] underline-offset-4 hover:underline transition-colors"
            >
              Change
            </Link>
          </div>
        ) : null}

        {welcome ? (
          <div className="mt-6">
            <Button href="/dashboard" variant="secondary" size="sm">
              Go to dashboard
            </Button>
          </div>
        ) : null}
      </motion.div>

      {/* Under 18: the second place somebody lands after the conversation, so
          the guardian form is offered here too, not only on /talk. */}
      {guardian.needed ? (
        <Alert
          tone="warning"
          title="A parent or guardian first"
          action={
            <Button size="sm" onClick={guardian.ask}>
              Fill it in together
            </Button>
          }
        >
          Because you are under 18, a parent or guardian needs to fill in a short form with you before
          your first session with a provider. You can still talk with TALK, and the emergency numbers —
          117 and 116 — are free to call at any time.
        </Alert>
      ) : null}

      {/* Not talked to TALK (nobody has to): she is offered, not required. */}
      {!talked || !intake ? (
        <Link
          href={talked ? "/talk?intake" : "/talk"}
          onClick={() => voice.unlock()}
          className="flex items-center justify-between gap-4 rounded-[28px] bg-[var(--sage)] text-[var(--cream)] px-6 md:px-8 py-6 hover:bg-[var(--sage-deep)] transition-colors"
        >
          <span className="text-[16px] md:text-[18px] font-medium">
            {talked ? "Tell TALK what you need" : "Not sure who to choose? TALK can suggest someone"}
          </span>
          <span className="h-10 w-10 rounded-full bg-[var(--accent)] flex items-center justify-center shrink-0">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden>
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </span>
        </Link>
      ) : null}

      {loading ? (
        <div
          role="status"
          aria-label="Finding providers for you"
          aria-busy="true"
          className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-2 lg:gap-6 xl:grid-cols-3"
        >
          <ProviderCardSkeleton />
          <ProviderCardSkeleton />
          <ProviderCardSkeleton />
        </div>
      ) : error ? (
        <EmptyState
          icon={<IconPeople />}
          title="We could not load providers"
          description="Please try again in a moment."
          action={<Button href="/support" variant="secondary">Contact support</Button>}
        />
      ) : matches && matches.length > 0 && shown?.length === 0 ? (
        <EmptyState
          icon={<IconPeople />}
          title={`No one matches “${query.trim()}”`}
          description="Try a name, a language like Wolof, or what you want help with."
          action={<Button variant="secondary" onClick={() => setQuery("")}>Clear the search</Button>}
        />
      ) : !matches || matches.length === 0 ? (
        <EmptyState
          icon={<IconPeople />}
          title="Providers are being verified"
          description="Every provider is credential-checked before they appear here. We will show you who fits as soon as they are ready."
        />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-2 lg:gap-6 xl:grid-cols-3">
          {(shown ?? matches).map((m, i) => (
            <ProviderCard
              key={m.profile.uid}
              profile={m.profile}
              index={i}
              reasons={intake ? m.reasons : undefined}
              best={Boolean(intake) && i === 0 && m.reasons.length > 0}
              onOpen={(p) => void openProvider(p)}
              onRead={(id, text) => void read(id, text)}
              speaking={speakingId === m.profile.uid}
            />
          ))}
        </div>
      )}

      <GuardianConsentModal {...guardian.modal} />
    </div>
  );
}
