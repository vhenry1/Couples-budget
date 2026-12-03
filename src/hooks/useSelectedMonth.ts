import { useSyncExternalStore } from 'react';
import { monthStart } from '../lib/dates';

/** The month picked on Home, shared with the Budget, Expenses and Add screens. */
let selected = monthStart(new Date());
const listeners = new Set<() => void>();

export function setSelectedMonth(month: string) {
  selected = month;
  listeners.forEach((l) => l());
}

export function useSelectedMonth(): [string, (month: string) => void] {
  const month = useSyncExternalStore((l) => (listeners.add(l), () => listeners.delete(l)), () => selected);
  return [month, setSelectedMonth];
}
