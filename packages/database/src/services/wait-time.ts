import type { WaitTimeEstimateResult } from "@makanmasak/shared-types";

interface WaitTable {
  capacity: number;
  isActive: boolean;
  isOccupied: boolean;
  estimatedFreeAt: Date | null;
}

export function calculateWaitTime(
  partySize: number,
  partiesAhead: number,
  tables: readonly WaitTable[],
  avgTurnover: number,
  now: Date,
  offsetMinutes: number,
): WaitTimeEstimateResult {
  let active = 0;
  let occupied = 0;
  let earliest = Infinity;
  for (const table of tables) {
    if (table.capacity < partySize || table.capacity > partySize + 2) continue;
    if (table.isActive) active++;
    if (table.isOccupied) {
      occupied++;
      if (table.estimatedFreeAt)
        earliest = Math.min(earliest, table.estimatedFreeAt.getTime());
    }
  }
  const suitable = active || 1;
  const availableTables = Math.max(0, suitable - occupied);
  let minutes = 5;
  if (!availableTables || partiesAhead > 0) {
    minutes = (partiesAhead * avgTurnover) / suitable;
    const hour = new Date(now.getTime() + offsetMinutes * 60000).getUTCHours();
    if (hour >= 18 && hour <= 20) minutes *= 1.2;
    else if (hour >= 14 && hour <= 17) minutes *= 0.9;
    const untilFree = (earliest - now.getTime()) / 60000;
    if (untilFree > 0 && untilFree < minutes) minutes -= 5;
    minutes = Math.max(minutes, 10);
  }
  return {
    estimatedWaitMinutes: Math.round(minutes / 5) * 5,
    partiesAhead,
    availableTables,
    confidence: calculateConfidence(partiesAhead, availableTables, avgTurnover),
  };
}

function calculateConfidence(
  partiesAhead: number,
  availableTables: number,
  avgTurnover: number,
): number {
  // 基礎信心度
  let confidence = 0.8;

  // 前方人數越多，信心度越低
  if (partiesAhead > 5) {
    confidence -= 0.1;
  }
  if (partiesAhead > 10) {
    confidence -= 0.1;
  }

  // 沒有可用桌位，信心度降低
  if (availableTables === 0) {
    confidence -= 0.2;
  }

  // 平均翻桌時間異常，信心度降低
  if (avgTurnover < 20 || avgTurnover > 90) {
    confidence -= 0.1;
  }

  return Math.max(0.3, Math.min(1.0, confidence));
}
