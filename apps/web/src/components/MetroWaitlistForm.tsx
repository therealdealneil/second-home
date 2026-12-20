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
          className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-950"
        >
          <p className="text-sm font-bold">You&apos;re on the list for {submittedCity}</p>
          <p className="mt-1 text-xs leading-relaxed text-emerald-800">
            We&apos;ll notify you as soon as the {submittedCity} Gujarat diaspora corridor opens.
          </p>
        </div>

        <button
          type="button"
          onClick={handleReset}
          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-100"
        >
          Submit another city
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={(event) => void handleSubmit(event)} noValidate className="space-y-4">
      <div className="space-y-2">
        <span id="waitlist-metro-label" className="block text-xs font-semibold text-slate-700">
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
                    ? "rounded-full border border-orange-600 bg-orange-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-xs transition disabled:cursor-not-allowed disabled:opacity-60"
                    : "rounded-full border border-slate-200 bg-slate-100 px-3.5 py-1.5 text-xs font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-200/70 disabled:cursor-not-allowed disabled:opacity-60"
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
            className="block text-xs font-semibold text-slate-700"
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
            placeholder="e.g., Sugar Land, TX"
            className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-orange-500 focus:bg-white focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
          />
        </div>
      ) : null}

      <div className="space-y-1.5">
        <label htmlFor="waitlist-contact" className="block text-xs font-semibold text-slate-700">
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
          className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 focus:border-orange-500 focus:bg-white focus:outline-none disabled:cursor-not-allowed disabled:opacity-60"
        />
      </div>

      {errorMessage ? (
        <p
          role="alert"
          aria-live="polite"
          className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900"
        >
          {errorMessage}
        </p>
      ) : null}

      <button
        type="submit"
        disabled={isSubmitting}
        className="w-full rounded-xl bg-orange-600 px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-orange-700 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isSubmitting ? "Joining Waitlist..." : "Join Expansion Waitlist"}
      </button>

      <p className="text-[11px] leading-relaxed text-slate-500">
        Your email or phone is used solely to announce your city&apos;s corridor launch. See our{" "}
        <Link
          href="/privacy"
          className="font-medium text-slate-700 underline hover:text-orange-700"
        >
          Privacy Policy
        </Link>{" "}
        and{" "}
        <Link href="/terms" className="font-medium text-slate-700 underline hover:text-orange-700">
          Terms of Service
        </Link>
        .
      </p>
    </form>
  );
}
