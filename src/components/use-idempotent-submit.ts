// nexxo-fp: 00eef76a
"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { initial, isLocked, isRetryable, onResult, type SubmitStatus } from "./idempotency-key";

export function useIdempotentSubmit(url: string, onSuccess?: () => void) {
  const router = useRouter();
  const keyState = useRef(initial());
  const lastBody = useRef<unknown>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [retryable, setRetryable] = useState(false);

  async function submit(body: unknown) {
    lastBody.current = body;
    setError(null);
    setSubmitting(true);
    let status: SubmitStatus = null;
    let message = "Request failed";
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Idempotency-Key": keyState.current.key },
        body: JSON.stringify(body),
      });
      status = res.status;
      if (status === 401) {
        router.push(`/sign-in?next=${encodeURIComponent(window.location.pathname)}`);
        return;
      }
      const data = await res.json().catch(() => ({}));
      message = data.message ?? data.error ?? message;
    } catch {
      message = "Network error";
    }
    keyState.current = onResult(keyState.current, status);
    setRetryable(isRetryable(status));
    setSubmitting(false);
    if (status !== null && status >= 200 && status < 300) {
      onSuccess?.();
      router.refresh();
      return;
    }
    if (status === 404 || status === 409) router.refresh();
    setError(message);
  }

  function discard() {
    keyState.current = initial();
    setRetryable(false);
    setError(null);
  }

  return {
    submit,
    retry: () => submit(lastBody.current),
    discard,
    retryable,
    submitting,
    locked: isLocked(submitting, retryable),
    error,
  };
}
