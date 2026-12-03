import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { createHousehold, createInvite, joinHousehold, listMembers, myHousehold } from '../api/households';
import { useSession } from './useSession';

export function useHousehold() {
  const session = useSession();
  return useQuery({ queryKey: ['household', session.data?.id], queryFn: myHousehold, enabled: !!session.data });
}

export function useMembers(householdId: string | undefined) {
  return useQuery({ queryKey: ['members', householdId], queryFn: () => listMembers(householdId!), enabled: !!householdId });
}

export function useCreateHousehold() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ name, displayName }: { name: string; displayName: string }) => createHousehold(name, displayName),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['household'] }),
  });
}

export function useJoinHousehold() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ code, displayName }: { code: string; displayName: string }) => joinHousehold(code, displayName),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['household'] }),
  });
}

export const useCreateInvite = () => useMutation({ mutationFn: createInvite });
