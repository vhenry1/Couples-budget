import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { archiveCategory, createCategory, listCategories, renameCategory } from '../api/categories';
import { useInvalidateBudget } from './useMonth';

export function useCategories(householdId: string | undefined) {
  return useQuery({ queryKey: ['categories', householdId], queryFn: () => listCategories(householdId!), enabled: !!householdId });
}

function useCategoryMutation<V>(householdId: string, fn: (v: V) => Promise<unknown>) {
  const qc = useQueryClient();
  const invalidate = useInvalidateBudget();
  return useMutation({
    mutationFn: fn,
    onSuccess: () => Promise.all([qc.invalidateQueries({ queryKey: ['categories', householdId] }), invalidate(householdId)]),
  });
}

export const useCreateCategory = (householdId: string) =>
  useCategoryMutation(householdId, ({ name, color }: { name: string; color: string }) => createCategory(householdId, name, color));
export const useRenameCategory = (householdId: string) =>
  useCategoryMutation(householdId, ({ id, name }: { id: string; name: string }) => renameCategory(id, name));
export const useArchiveCategory = (householdId: string) =>
  useCategoryMutation(householdId, (id: string) => archiveCategory(id));
