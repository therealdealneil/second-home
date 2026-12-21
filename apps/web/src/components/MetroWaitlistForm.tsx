"use client";

import {
  WAITLIST_TARGET_METROS,
  WaitlistSignupResponseSchema,
  validateWaitlistSubmission,
  type WaitlistMetro,
} from "@second-home/shared";
import Link from "next/link";
import { useRef, useState, type FormEvent, type KeyboardEvent } from "react";

type ApiErrorPayload = {
  message?: unknown;
};

export function MetroWaitlistForm() {
  const [metro, setMetro] = useState<WaitlistMetro>("Austin, TX");
  const [customCity, setCustomCity] = useState("");
  // Kept strictly in ephemeral React state — never persisted in localStorage, sessionStorage, or cookies.
  const [contact, setContact] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const isSubmittingRef = useRef(false);
  const radioRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [submittedCity, setSubmittedCity] = useState<string | null>(null);

  function handleMetroKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (isSubmitting) {
      return;
    }
    let nextIndex: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      nextIndex = (index + 1) % WAITLIST_TARGET_METROS.length;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      nextIndex = (index - 1 + WAITLIST_TARGET_METROS.length) % WAITLIST_TARGET_METROS.length;
    }
    if (nextIndex === null) {
      return;
    }
    event.preventDefault();
    const nextMetro = WAITLIST_TARGET_METROS[nextIndex];
    if (nextMetro) {
      setMetro(nextMetro);
      setErrorMessage(null);
      radioRefs.current[nextIndex]?.focus();
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isSubmittingRef.current) {
      return;
    }

    const validated = validateWaitlistSubmission({
      metro,
      customCity: metro === "Other" ? customCity : undefined,
      contact,
    });
    if (!validated.ok) {
      setErrorMessage(validated.error);
      return;
    }

    isSubmittingRef.current = true;
    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const response = await fetch("/api/waitlist", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          metro,
          ...(metro === "Other" ? { customCity } : {}),
          contact,
        }),
      });

      const rawBody: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const apiMessage =
          typeof (rawBody as ApiErrorPayload | null)?.message === "string"
            ? ((rawBody as ApiErrorPayload).message as string)
            : "Unable to join the waitlist right now.";
        setErrorMessage(apiMessage);
        return;
      }

      const parsed = WaitlistSignupResponseSchema.safeParse(rawBody);
      if (!parsed.success) {
        setErrorMessage("Received an unexpected response. Please try again.");
        return;
      }

      setSubmittedCity(parsed.data.resolvedCity);
      setContact("");
      setCustomCity("");
    } catch {
      setErrorMessage("Unable to reach the waitlist service. Please try again.");
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  }

  function handleReset() {
    setSubmittedCity(null);
    setErrorMessage(null);
  }

  if (submittedCity) {
    return (
      <div className="space-y-4">
        <div
          role="status"
          className="rounded-md border border-light-secondary bg-light-secondary-container p-5 text-light-on-secondary-container"
        >
          <div className="flex items-center gap-2">
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
              check_circle
            </span>
            <p className="font-headline text-title-lg">
              You&apos;re on the list for {submittedCity}!
            </p>
          </div>
          <p className="mt-1.5 font-body text-body-md leading-relaxed">
            We&apos;ll send one note as soon as Gujarat households in {submittedCity} unlock their
            neighborhood map.
          </p>
        </div>

        <button
          type="button"
          onClick={handleReset}
          className="w-full rounded-full border border-light-outline-variant bg-light-surface-container-low px-4 py-2.5 font-label text-label-md text-light-on-surface transition-colors duration-120 hover:bg-light-surface-container"
        >
          Submit another city
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-4">
      <div className="space-y-2">
        <span
          id="waitlist-metro-label"
          className="block font-label text-label-md text-light-on-surface"
        >
          Next Corridor City
        </span>
        <div
          role="radiogroup"
          aria-labelledby="waitlist-metro-label"
          className="flex flex-wrap gap-2"
        >
          {WAITLIST_TARGET_METROS.map((option, index) => {
            const selected = metro === option;
            return (
              <button
                key={option}
                ref={(el) => {
                  radioRefs.current[index] = el;
                }}
                type="button"
                role="radio"
                aria-checked={selected}
                tabIndex={selected ? 0 : -1}
                disabled={isSubmitting}
                onKeyDown={(event) => handleMetroKeyDown(event, index)}
                onClick={() => {
                  setMetro(option);
                  setErrorMessage(null);
                }}
                className={
                  selected
                    ? "rounded-full bg-light-primary px-4 py-2 font-label text-label-md text-light-on-primary transition-colors duration-120 disabled:cursor-not-allowed disabled:opacity-60"
                    : "rounded-full border border-light-outline-variant bg-light-surface-container-low px-4 py-2 font-label text-label-md text-light-on-surface transition-colors duration-120 hover:bg-light-surface-container disabled:cursor-not-allowed disabled:opacity-60"
                }
              >
                {option}
              </button>
            );
          })}
        </div>
      </div>

      {metro === "Other" ? (
        <div className="space-y-1.5">
          <label
            htmlFor="waitlist-custom-city"
            className="block font-label text-label-md text-light-on-surface"
          >
            Your City
          </label>
          <input
            id="waitlist-custom-city"
            type="text"
            maxLength={80}
            disabled={isSubmitting}
            value={customCity}
            onChange={(event) => {
              setCustomCity(event.target.value);
              setErrorMessage(null);
            }}
            placeholder="e.g., Edison, NJ or Sugar Land, TX"
            className="w-full rounded-md border border-light-outline-variant bg-light-surface-container-low px-4 py-3 font-body text-body-md text-light-on-surface placeholder:text-light-on-surface-variant focus:border-light-primary focus:bg-light-surface-container-lowest focus:outline-none focus:ring-2 focus:ring-light-primary/20 disabled:cursor-not-allowed disabled:opacity-60"
          />
        </div>
      ) : null}

      <div className="space-y-1.5">
        <label
          htmlFor="waitlist-contact"
          className="block font-label text-label-md text-light-on-surface"
        >
          Email or Mobile Number
        </label>
        <input
          id="waitlist-contact"
          type="text"
          inputMode="email"
          autoComplete="email"
          maxLength={120}
          disabled={isSubmitting}
          value={contact}
          onChange={(event) => {
            setContact(event.target.value);
            setErrorMessage(null);
          }}
          placeholder="you@example.com or +1 (512) 555-0199"
          className="w-full rounded-md border border-light-outline-variant bg-light-surface-container-low px-4 py-3 font-body text-body-md text-light-on-surface placeholder:text-light-on-surface-variant focus:border-light-primary focus:bg-light-surface-container-lowest focus:outline-none focus:ring-2 focus:ring-light-primary/20 disabled:cursor-not-allowed disabled:opacity-60"
        />
      </div>

      {errorMessage ? (
        <p
          role="alert"
          aria-live="polite"
          className="rounded-md border border-light-error/30 bg-light-error-container px-3 py-2 font-body text-body-sm font-semibold text-light-on-error-container"
        >
          {errorMessage}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={isSubmitting}
        className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-light-primary px-6 py-3.5 font-label text-label-lg text-light-on-primary transition-colors duration-120 hover:bg-light-primary-container disabled:cursor-not-allowed disabled:opacity-60"
      >
        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
          notifications_active
        </span>
        <span>{isSubmitting ? "Joining Waitlist..." : "Join Expansion Waitlist"}</span>
      </button>

      <p className="font-body text-body-sm leading-relaxed text-light-on-surface-variant">
        Your email or phone is used solely to announce your city&apos;s launch. See our{" "}
        <Link
          href="/privacy"
          className="text-light-primary underline hover:text-light-primary-container"
        >
          Privacy Policy
        </Link>{" "}
        and{" "}
        <Link
          href="/terms"
          className="text-light-primary underline hover:text-light-primary-container"
        >
          Terms of Service
        </Link>
        .
      </p>
    </form>
  );
}
