"use client";

import Link from "next/link";
import { voice } from "@/lib/audio/lines";
import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { SPRING_SOFT } from "@/components/motion/primitives";
import { useAuth } from "@/components/AuthProvider";
import Card, { StatTile, DarkPanel } from "@/components/ui/Card";
import Button from "@/components/ui/Button";
import { Alert, EmptyState } from "@/components/ui/Feedback";
import MoodTrendChart from "@/components/app/MoodTrendChart";
import HomeActivity from "@/components/app/HomeActivity";
import ProviderCard, { ProviderCardSkeleton } from "@/components/providers/ProviderCard";
import { useMatches } from "@/lib/useMatches";
import { useOpenProvider } from "@/lib/useOpenProvider";
import GuardianConsentModal from "@/components/therapy/GuardianConsentModal";
import {
  IconMood,
  IconJournal,
  IconMic,
  IconResources,
  IconPeople,
} from "@/components/ui/icons";
import {
  averageMood,
  hasCheckedInToday,
  moodStreak,
  watchJournalEntries,
  watchMoodEntries,
} from "@/lib/wellbeing";
import { loadPublicResources } from "@/lib/content/resources-feed";
import { resourceCatalogue, suggestResource, type PublicResource } from "@/lib/content/resources";
import { AI_TIERS, type JournalEntry, type MoodEntry } from "@/lib/models";
import { formatDalasi } from "@/lib/money";

/**
 * Patient home.
 *
 * Providers first, then whatever is actually waiting on them.
 *
 * The point of Talk is getting someone to the right person, so the first thing
 * on the page is who fits them — picked from what they told Talk, if they
 * talked to her — with "View all" one tap away.
 *
 * Somebody who has not talked to TALK sees both ways to begin above that:
 * choose a provider themselves, or talk to TALK first. Neither is the
 * default and neither is in the way of the other (2026-12-18). Straight after it comes the conversation
 * with something unread in it and the session that is coming up, because those
 * are what a returning person opened the app to check, and HomeActivity shows
 * nothing at all until one of them exists.
 *
 * The check-in and journal follow, for anyone who wants them. They stay in the
 * product and in the menu; they are simply not what anyone came for. Crisis
 * help is reachable from here without scrolling past anything.
 */

function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

export default function DashboardPage() {
  const { user, profile } = useAuth();
  const intake = profile?.intake ?? null;
  /** Has had the first conversation with TALK. Nobody has to. */
  const talked = Boolean(profile?.onboarded);
  // `error` was never read here, so a failed directory read rendered as
  // "Providers are being verified" — a cheerful sentence about the wrong
  // problem, on the first screen somebody sees.
  const { matches, error: matchesError, loading: matchesLoading } = useMatches(intake);
  const { open: openProvider, guardian } = useOpenProvider();
  const [moods, setMoods] = useState<MoodEntry[] | null>(null);
  const [journal, setJournal] = useState<JournalEntry[] | null>(null);
  // The starter articles until the published ones arrive, so the card never waits.
  const [resources, setResources] = useState<PublicResource[]>(() => resourceCatalogue(null));

  useEffect(() => {
    let current = true;
    void loadPublicResources().then((found) => {
      if (current) setResources(found);
    });
    return () => {
      current = false;
    };
  }, []);

  useEffect(() => {
    if (!user) return;
    const unsubMood = watchMoodEntries(user.uid, setMoods, 30);
    const unsubJournal = watchJournalEntries(user.uid, setJournal, 3);
    return () => {
      unsubMood();
      unsubJournal();
    };
  }, [user]);

  const moodList = moods ?? [];
  const checkedIn = hasCheckedInToday(moodList);
  const streak = moodStreak(moodList);
  const avg = averageMood(moodList.slice(0, 14));

  const firstName =
    (profile?.displayName ?? user?.displayName ?? "").split(" ")[0] || null;

  // Suggest an article on what they told TALK about, falling back to the
  // newest published one rather than showing nothing.
  const suggested = suggestResource(resources, intake?.concerns ?? [], profile?.goals ?? []);

  return (
    <div className="space-y-8">
      <motion.div
        initial={{ y: 16, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={SPRING_SOFT}
      >
        <p className="eyebrow">
          {new Date().toLocaleDateString("en-GB", {
            weekday: "long",
            day: "numeric",
            month: "long",
          })}
        </p>
        <h1 className="mt-2 font-display text-[30px] md:text-[40px] leading-[1.08] font-medium">
          {greeting()}
          {firstName ? `, ${firstName}.` : "."}
        </h1>
      </motion.div>

      {/* New here: both ways in, side by side. */}
      {!talked ? <TwoWaysToBegin /> : null}

      {/* Providers for you — the first option, always. */}
      <section>
        <div className="flex items-end justify-between gap-4 mb-4">
          <h2 className="text-[20px] md:text-[24px] font-display font-medium">
            {talked ? "Providers for you" : "Verified providers"}
          </h2>
          <Link
            href="/matches"
            className="text-[13.5px] font-medium text-[var(--accent)] underline-offset-4 hover:underline transition-colors shrink-0"
          >
            View all
          </Link>
        </div>
        {matchesLoading ? (
          <div role="status" aria-label="Finding providers for you" aria-busy="true" className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4">
            <ProviderCardSkeleton tile />
            <ProviderCardSkeleton tile />
            <ProviderCardSkeleton tile />
          </div>
        ) : matchesError ? (
          <EmptyState
            icon={<IconPeople />}
            title="We could not load providers just now"
            description="This is on our side, not yours. Pull to refresh, or try again in a minute."
          />
        ) : matches && matches.length ? (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 md:gap-4">
            {matches.slice(0, 3).map((m, i) => (
              <ProviderCard
                key={m.profile.uid}
                profile={m.profile}
                index={i}
                reasons={intake ? m.reasons : undefined}
                best={Boolean(intake) && i === 0 && m.reasons.length > 0}
                compact
                tile
                onOpen={(p) => void openProvider(p)}
              />
            ))}
          </div>
        ) : (
          <EmptyState
            icon={<IconPeople />}
            title="Providers are being verified"
            description="Every provider is checked before they appear. Who fits you will show here as soon as they are ready."
          />
        )}
        {talked && !intake ? (
          <Link
            href="/talk?intake"
            onClick={() => voice.unlock()}
            className="mt-4 inline-block text-[13.5px] font-medium text-[var(--accent)] underline-offset-4 hover:underline transition-colors"
          >
            Tell TALK what you need for better matches
          </Link>
        ) : null}
      </section>

      {/* Anything waiting: an unread conversation, the next session. Renders
          nothing at all for somebody who has neither yet. */}
      <HomeActivity />

      {/* Check-in prompt */}
      {!checkedIn ? (
        <DarkPanel padding="px-6 md:px-10 py-8 md:py-10">
          <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-6 md:gap-10 items-center">
            <div>
              <p className="text-[11px] uppercase tracking-[0.22em] text-white/65">
                Today
              </p>
              <h2 className="mt-3 text-[24px] md:text-[32px] leading-tight font-display font-medium">
                How are you feeling?
              </h2>
              <p className="mt-3 text-[14px] leading-relaxed text-white/70 max-w-[420px]">
                One tap. It takes ten seconds and it is the thing that makes the
                rest of this useful over time.
              </p>
            </div>
            <Button href="/mood" size="lg">
              Check in
            </Button>
          </div>
        </DarkPanel>
      ) : (
        <Alert tone="success" title="You checked in today">
          {streak > 1
            ? `That is ${streak} days in a row.`
            : "Come back tomorrow to start a streak."}
        </Alert>
      )}

      {/* Snapshot */}
      {moodList.length > 0 ? (
        <>
          <div className="grid grid-cols-2 md:grid-cols-3 gap-3 md:gap-4">
            <StatTile
              label="Streak"
              value={streak}
              caption={streak === 1 ? "day" : "days"}
              icon={<IconMood />}
            />
            <StatTile
              label="14-day average"
              value={avg ? avg.toFixed(1) : "—"}
              caption="out of 5"
              delay={0.05}
            />
            <StatTile
              label="Journal entries"
              value={journal?.length ?? 0}
              caption="recent"
              delay={0.1}
              icon={<IconJournal />}
              className="col-span-2 md:col-span-1"
            />
          </div>

          <Card radius="md" padding="p-6 md:p-8" reveal={false}>
            <div className="flex items-center justify-between gap-4 mb-2">
              <h2 className="font-display text-[20px] font-medium">Your mood</h2>
              <Link
                href="/mood"
                className="text-[13.5px] font-medium text-[var(--accent)] underline-offset-4 hover:underline transition-colors"
              >
                All check-ins
              </Link>
            </div>
            <MoodTrendChart entries={moodList} />
          </Card>
        </>
      ) : null}

      {/* Recent journal */}
      {journal && journal.length > 0 ? (
        <div>
          <div className="flex items-center justify-between gap-4 mb-4">
            <h2 className="eyebrow">
              Recent writing
            </h2>
            <Link
              href="/journal"
              className="text-[13.5px] font-medium text-[var(--accent)] underline-offset-4 hover:underline transition-colors"
            >
              All entries
            </Link>
          </div>
          <ul className="space-y-2">
            {journal.map((entry) => (
              <li key={entry.id}>
                <Link
                  href={`/journal/${entry.id}`}
                  className="block rounded-2xl bg-[var(--surface)] px-5 py-4 hover:bg-[var(--dark)]/[.02] transition-colors"
                >
                  <p className="text-[14px] font-medium">
                    {entry.title || "Untitled entry"}
                  </p>
                  <p className="mt-1 text-[12px] text-[var(--muted)]">
                    {new Date(entry.createdAt).toLocaleDateString("en-GB", {
                      day: "numeric",
                      month: "long",
                    })}
                  </p>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* Next steps */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card hover radius="md" padding="p-6" delay={0}>
          <span className="arch h-11 w-10 rounded-b-lg bg-[var(--sage)] text-[var(--cream)] flex items-center justify-center">
            <IconJournal />
          </span>
          <h3 className="font-display mt-5 text-[20px] font-medium">Write something</h3>
          <p className="mt-2 text-[13px] text-[var(--muted)] leading-relaxed">
            Private, and there are prompts if you are stuck.
          </p>
          <Link
            href="/journal/new"
            className="mt-4 inline-block text-[13.5px] font-medium text-[var(--accent)] underline-offset-4 hover:underline transition-colors"
          >
            Open journal
          </Link>
        </Card>

        <Card hover radius="md" padding="p-6" delay={0.05}>
          <span className="arch h-11 w-10 rounded-b-lg bg-[var(--sage)] text-[var(--cream)] flex items-center justify-center">
            <IconResources />
          </span>
          <h3 className="font-display mt-5 text-[20px] font-medium">
            {suggested ? suggested.title : "The resource centre"}
          </h3>
          <p className="mt-2 text-[13px] text-[var(--muted)] leading-relaxed">
            {suggested ? suggested.summary : "Short reads and exercises for the things people carry."}
          </p>
          <Link
            href={suggested ? `/resources/${suggested.slug}` : "/resources"}
            className="mt-4 inline-block text-[13.5px] font-medium text-[var(--accent)] underline-offset-4 hover:underline transition-colors"
          >
            {suggested ? "Read it" : "Have a look"}
          </Link>
        </Card>

        <Card hover radius="md" padding="p-6" delay={0.1}>
          <span className="arch h-11 w-10 rounded-b-lg bg-[var(--sage)] text-[var(--cream)] flex items-center justify-center">
            <IconMic />
          </span>
          <h3 className="font-display mt-5 text-[20px] font-medium">Talk it through</h3>
          <p className="mt-2 text-[13px] text-[var(--muted)] leading-relaxed">
            TALK listens whenever you need her, in your language.
          </p>
          <Link
            href="/talk"
            onClick={() => voice.unlock()}
            className="mt-4 inline-block text-[13.5px] font-medium text-[var(--accent)] underline-offset-4 hover:underline transition-colors"
          >
            Open TALK
          </Link>
        </Card>
      </div>

      <p className="text-[13px] text-[var(--muted)] pt-4">
        If you are in danger right now,{" "}
        <Link
          href="/crisis"
          className="underline underline-offset-4 text-[var(--foreground)]"
        >
          the emergency numbers are free to call
        </Link>
        .
      </p>

      <GuardianConsentModal {...guardian.modal} />
    </div>
  );
}

/**
 * The two ways to begin, for somebody who has not talked to TALK. Choosing a
 * provider comes first on the page because it costs nothing to look; TALK is
 * beside it, with her price on the card, so nobody meets it as a surprise.
 */
function TwoWaysToBegin() {
  const first = AI_TIERS.initial;
  return (
    <section aria-labelledby="two-ways">
      <h2 id="two-ways" className="text-[20px] md:text-[24px] font-display font-medium mb-4">
        Two ways to begin
      </h2>
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4">
        <Card radius="md" padding="p-6" className="flex flex-col">
          <span className="arch h-11 w-10 rounded-b-lg bg-[var(--accent)] text-white flex items-center justify-center">
            <IconPeople />
          </span>
          <h3 className="font-display mt-5 text-[20px] font-medium">Book a provider directly</h3>
          <p className="mt-2 flex-1 text-[13.5px] text-[var(--muted)] leading-relaxed">
            Choose from providers our team has checked. Pick a time and book a session straight away, or
            send them a message first.
          </p>
          <div className="mt-5">
            <Button href="/matches" size="sm">
              Choose a provider
            </Button>
          </div>
        </Card>
        <Card radius="md" padding="p-6" delay={0.05} className="flex flex-col">
          <span className="arch h-11 w-10 rounded-b-lg bg-[var(--sage)] text-[var(--cream)] flex items-center justify-center">
            <IconMic />
          </span>
          <h3 className="font-display mt-5 text-[20px] font-medium">Talk to TALK first</h3>
          <p className="mt-2 flex-1 text-[13.5px] text-[var(--muted)] leading-relaxed">
            Up to {first.durationSec / 60} minutes in English, Wolof, Mandinka or Pulaar, for{" "}
            {formatDalasi(first.amountMinor)}. Say what is going on, and TALK suggests who fits you.
          </p>
          <div className="mt-5">
            <Button href="/talk" variant="secondary" size="sm">
              Begin with TALK
            </Button>
          </div>
        </Card>
      </div>
    </section>
  );
}
