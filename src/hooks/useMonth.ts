import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { monthSummary, saveMonthBudget } from '../api/budget';

export const monthKey = (householdId: string | undefined, month?: string) =>
  month ? ['month', householdId, month] : ['month', householdId];

/** Budget changes in one month change every later month's carry-over, so refresh them all. */
export function useInvalidateBudget() {
  const qc = useQueryClient();
  return (householdId: string) => Promise.all([
    qc.invalidateQueries({ queryKey: monthKey(householdId) }),
    qc.invalidateQueries({ queryKey: ['expenses', householdId] }),
  ]);
}

export function useMonth(householdId: string | undefined, month: string) {
  return useQuery({
    queryKey: monthKey(householdId, month),
    queryFn: () => monthSummary(householdId!, month),
    enabled: !!householdId,
    refetchInterval: 30_000, // pick up the partner's changes while the screen is open
  });
}

export function useSaveMonthBudget(householdId: string, month: string) {
  const invalidate = useInvalidateBudget();
  return useMutation({
    mutationFn: ({ totalCents, amounts }: { totalCents: number; amounts: Record<string, number> }) =>
      saveMonthBudget(householdId, month, totalCents, amounts),
    onSuccess: () => invalidate(householdId),
  });
}
