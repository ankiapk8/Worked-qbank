import { type Response } from "express";

export const FREE_TIER = {
  MAX_CARDS_PER_DECK: Number.MAX_SAFE_INTEGER,
  MAX_DECKS: Number.MAX_SAFE_INTEGER,
  MAX_APKG_EXPORTS_PER_DAY: Number.MAX_SAFE_INTEGER,
} as const;

export interface LimitError {
  limitReached: true;
  feature: string;
  requiredPlan: "pro";
  message: string;
}

export function sendLimitError(_res: Response, _feature: string, _message: string): void {}

export async function checkIsPro(_userId?: string | null): Promise<boolean> {
  return true;
}

export async function countAllDecksByUser(_userId: string): Promise<number> {
  return 0;
}

export async function checkDeckQuota(
  _key: string,
  _userId: string | null,
): Promise<{ allowed: boolean; currentCount: number }> {
  return { allowed: true, currentCount: 0 };
}

export async function recordDeckCreation(_key: string): Promise<void> {}

export async function checkExportQuota(_key: string): Promise<{ allowed: boolean }> {
  return { allowed: true };
}

export async function recordExport(_key: string): Promise<void> {}
