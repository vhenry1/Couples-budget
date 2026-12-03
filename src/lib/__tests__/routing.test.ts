import { resolveRoute } from '../routing';

describe('resolveRoute', () => {
  it('waits while session or household are loading', () => {
    expect(resolveRoute({ sessionLoading: true })).toBe('loading');
    expect(resolveRoute({ session: { id: 'u' }, householdLoading: true })).toBe('loading');
  });
  it('sends signed-out people to sign in', () => {
    expect(resolveRoute({ session: null })).toBe('auth');
  });
  it('sends people without a household to setup', () => {
    expect(resolveRoute({ session: { id: 'u' }, household: null })).toBe('setup');
  });
  it('sends people with a household into the app', () => {
    expect(resolveRoute({ session: { id: 'u' }, household: { id: 'h' } })).toBe('app');
  });

  it('shows a retry screen when loading fails instead of guessing', () => {
    expect(resolveRoute({ sessionError: true })).toBe('error');
    expect(resolveRoute({ session: { id: 'u' }, householdError: true })).toBe('error');
  });
});
