export type Route = 'loading' | 'error' | 'auth' | 'setup' | 'app';

/**
 * Where a person belongs: signed out → auth, no household → setup, otherwise the app.
 * A failed load is 'error' (retry), never treated as "signed out" or "no household".
 */
export function resolveRoute(s: {
  sessionLoading?: boolean; sessionError?: boolean; session?: { id: string } | null;
  householdLoading?: boolean; householdError?: boolean; household?: { id: string } | null;
}): Route {
  if (s.sessionLoading) return 'loading';
  if (s.sessionError) return 'error';
  if (!s.session) return 'auth';
  if (s.householdLoading) return 'loading';
  if (s.householdError) return 'error';
  return s.household ? 'app' : 'setup';
}
