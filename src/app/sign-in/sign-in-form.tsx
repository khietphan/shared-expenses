// nexxo-fp: bd7a1ce5
"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";

async function post(url: string, body: unknown): Promise<Response> {
  return fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function SignInForm({ next }: { next: string }) {
  const router = useRouter();
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent, url: string, body: unknown, onOk: () => void) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await post(url, body);
      if (res.ok) return onOk();
      const data = (await res.json().catch(() => null)) as { error?: string } | null;
      if (res.status === 429) setError("Too many attempts, try again later");
      else if (res.status === 400 && data?.error === "invalid_code")
        setError("Invalid or expired code");
      else setError("Something went wrong, please try again");
    } catch {
      setError("Something went wrong, please try again");
    } finally {
      setBusy(false);
    }
  }

  const input = "w-full rounded border border-gray-300 px-3 py-2";
  const button = "w-full rounded bg-black px-3 py-2 text-white disabled:opacity-50";

  return (
    <div className="space-y-4">
      {step === "email" ? (
        <form
          className="space-y-3"
          onSubmit={(e) =>
            submit(e, "/api/auth/request-code", { email }, () => setStep("code"))
          }
        >
          <input
            className={input}
            type="email"
            required
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            disabled={busy}
            onChange={(e) => setEmail(e.target.value)}
          />
          <button className={button} type="submit" disabled={busy}>
            Send code
          </button>
        </form>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) =>
            submit(e, "/api/auth/verify", { email, code }, () => {
              router.push(next);
              router.refresh();
            })
          }
        >
          <p className="text-sm text-gray-600">Enter the 6-digit code sent to {email}.</p>
          <input
            className={input}
            inputMode="numeric"
            pattern="\d{6}"
            maxLength={6}
            required
            autoComplete="one-time-code"
            placeholder="123456"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <button className={button} type="submit" disabled={busy}>
            Verify
          </button>
          <button
            className="w-full text-sm text-gray-600 underline disabled:opacity-50"
            type="button"
            disabled={busy}
            onClick={() => {
              setCode("");
              setError(null);
              setStep("email");
            }}
          >
            Change email or get a new code
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
