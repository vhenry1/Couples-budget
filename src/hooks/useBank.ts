import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  acceptImport, disconnectBank, inboxCount, linkBank, listBankLinks, listInbox, matchImport, setAccountIncluded,
  skipImport, syncNow, unskipImport, type Enrollment,
} from '../api/bank';
import { bankConfig } from '../lib/config';
import { useInvalidateBudget } from './useMonth';

export const useBankLinks = (h: string | undefined) =>
  useQuery({ queryKey: ['bankLinks', h], queryFn: () => listBankLinks(h!), enabled: !!h });

export const useInbox = (h: string | undefined, status: 'new' | 'skipped') =>
  useQuery({ queryKey: ['inbox', h, status], queryFn: () => listInbox(h!, status), enabled: !!h });

/** Only asks when bank import is set up, so households without it never query the bank tables. */
export const useInboxCount = (h: string | undefined) =>
  useQuery({ queryKey: ['inboxCount', h], queryFn: () => inboxCount(h!), enabled: !!h && !!bankConfig(), refetchInterval: 30_000 });

/** Anything that changes the inbox can change budgets (accepting adds an expense), so refresh all three. */
function useInvalidateInbox(h: string) {
  const qc = useQueryClient();
  const invalidateBudget = useInvalidateBudget();
  return () => Promise.all([
    qc.invalidateQueries({ queryKey: ['inbox', h] }),
    qc.invalidateQueries({ queryKey: ['inboxCount', h] }),
    invalidateBudget(h),
  ]);
}

function useInboxMutation<V>(h: string, fn: (v: V) => Promise<unknown>) {
  const invalidate = useInvalidateInbox(h);
  // Refresh on error too: "already decided" means the list is stale.
  return useMutation({ mutationFn: fn, onSettled: () => invalidate() });
}

export const useAcceptImport = (h: string) =>
  useInboxMutation(h, ({ id, categoryId }: { id: string; categoryId: string }) => acceptImport(id, categoryId));
export const useMatchImport = (h: string) =>
  useInboxMutation(h, ({ id, expenseId }: { id: string; expenseId: string }) => matchImport(id, expenseId));
export const useSkipImport = (h: string) => useInboxMutation(h, (id: string) => skipImport(id));
export const useUnskipImport = (h: string) => useInboxMutation(h, (id: string) => unskipImport(id));

function useBankMutation<V, R>(h: string, fn: (v: V) => Promise<R>) {
  const qc = useQueryClient();
  const invalidate = useInvalidateInbox(h);
  return useMutation({
    mutationFn: fn,
    onSettled: () => Promise.all([qc.invalidateQueries({ queryKey: ['bankLinks', h] }), invalidate()]),
  });
}

export const useLinkBank = (h: string) => useBankMutation(h, (e: Enrollment) => linkBank(e));
export const useSyncNow = (h: string) => useBankMutation(h, () => syncNow());
export const useDisconnectBank = (h: string) => useBankMutation(h, (linkId: string) => disconnectBank(linkId));
export const useSetAccountIncluded = (h: string) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ accountId, include }: { accountId: string; include: boolean }) => setAccountIncluded(accountId, include),
    onSettled: () => qc.invalidateQueries({ queryKey: ['bankLinks', h] }),
  });
};
