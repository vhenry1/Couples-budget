export type Route = 'loading' | 'auth' | 'setup' | 'app';

/** Where a person belongs: signed out → auth, no household → setup, otherwise the app. */
export function resolveRoute(s: {
  sessionLoading?: boolean; session?: { id: string } | null;
  householdLoading?: boolean; household?: { id: string } | null;
}): Route {
  if (s.sessionLoading) return 'loading';
  if (!s.session) return 'auth';
  if (s.householdLoading) return 'loading';
  return s.household ? 'app' : 'setup';
}
