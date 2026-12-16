// nexxo-fp: de70eeea
import { ValidationError } from "./money";

export type Share = { userId: string; amount: number };

function sortedParticipants(participantIds: string[]): string[] {
  if (participantIds.length === 0) {
    throw new ValidationError("Participants required");
  }
  if (new Set(participantIds).size !== participantIds.length) {
    throw new ValidationError("Duplicate participants");
  }
  return [...participantIds].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

export function allocateEqual(total: number, participantIds: string[]): Share[] {
  const ids = sortedParticipants(participantIds);
  const base = Math.floor(total / ids.length);
  const remainder = total % ids.length;
  return ids.map((userId, i) => ({
    userId,
    amount: i < remainder ? base + 1 : base,
  }));
}

export function validateExact(
  total: number,
  participantIds: string[],
  shares: Share[],
): Share[] {
  const ids = sortedParticipants(participantIds);
  const shareIds = shares.map((s) => s.userId);
  if (new Set(shareIds).size !== shareIds.length) {
    throw new ValidationError("Duplicate share user");
  }
  const participants = new Set(ids);
  if (shareIds.some((id) => !participants.has(id))) {
    throw new ValidationError("Share for non-participant");
  }
  if (shares.length !== ids.length) {
    throw new ValidationError("Missing share for participant");
  }
  if (shares.some((s) => !Number.isSafeInteger(s.amount) || s.amount <= 0)) {
    throw new ValidationError("Share amount must be a positive integer");
  }
  const sum = shares.reduce((acc, s) => acc + s.amount, 0);
  if (sum !== total) {
    throw new ValidationError("Shares do not sum to total");
  }
  return [...shares].sort((a, b) =>
    a.userId < b.userId ? -1 : a.userId > b.userId ? 1 : 0,
  );
}
