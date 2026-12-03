import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { auth } from '../lib/neon';

export const useSession = () => useQuery({ queryKey: ['session'], queryFn: () => auth.getSession(), staleTime: Infinity });

function useAuthAction<A extends unknown[]>(fn: (...args: A) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (args: A) => fn(...args), onSuccess: () => qc.resetQueries() });
}

export const useSignIn = () => useAuthAction((email: string, password: string) => auth.signIn(email, password));
export const useSignUp = () => useAuthAction((email: string, password: string, name: string) => auth.signUp(email, password, name));
export const useSignOut = () => useAuthAction(() => auth.signOut());
