import { useMutation, useQuery } from '@tanstack/react-query';
import {
  addExpense, deleteExpense, getExpense, listExpenses, updateExpense, type ExpensePatch, type NewExpense,
} from '../api/expenses';
import { useInvalidateBudget } from './useMonth';

export function useExpenses(householdId: string | undefined, month: string, categoryId?: string) {
  return useQuery({
    queryKey: ['expenses', householdId, month, categoryId ?? 'all'],
    queryFn: () => listExpenses(householdId!, month, categoryId),
    enabled: !!householdId,
  });
}

export const useExpense = (id: string) => useQuery({ queryKey: ['expense', id], queryFn: () => getExpense(id) });

export function useAddExpense(householdId: string) {
  const invalidate = useInvalidateBudget();
  return useMutation({ mutationFn: (e: NewExpense) => addExpense(householdId, e), onSuccess: () => invalidate(householdId) });
}

export function useUpdateExpense(householdId: string) {
  const invalidate = useInvalidateBudget();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: ExpensePatch }) => updateExpense(id, patch),
    onSuccess: () => invalidate(householdId),
  });
}

export function useDeleteExpense(householdId: string) {
  const invalidate = useInvalidateBudget();
  return useMutation({ mutationFn: (id: string) => deleteExpense(id), onSuccess: () => invalidate(householdId) });
}
