// nexxo-fp: 6f3cf097
export type KeyState = { key: string };

/** HTTP status, or null when no response arrived (network error). */
export type SubmitStatus = number | null;

export function initial(): KeyState {
  return { key: crypto.randomUUID() };
}

export function isRetryable(status: SubmitStatus): boolean {
  return status === null || status >= 500;
}

// 4xx: request was rejected and the user will edit the body, so a reused key would conflict.
export function onResult(state: KeyState, status: SubmitStatus): KeyState {
  return isRetryable(status) ? state : initial();
}

// Inputs lock while a request is in flight or awaiting Retry, so Retry resends exactly what is shown.
export function isLocked(submitting: boolean, retryable: boolean): boolean {
  return submitting || retryable;
}
