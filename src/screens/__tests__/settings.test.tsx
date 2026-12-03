import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Share } from 'react-native';
import * as households from '../../api/households';
import { auth } from '../../lib/neon';
import SettingsScreen from '../SettingsScreen';
import { renderWithClient } from '../../test/render';

jest.mock('../../lib/neon', () => ({
  auth: { getSession: jest.fn(async () => ({ id: 'u1', name: 'J' })), signOut: jest.fn(async () => undefined) }, db: {},
}));
jest.mock('../../api/households');
jest.mock('expo-router', () => ({ router: { back: jest.fn(), push: jest.fn() } }));

beforeEach(() => {
  (households.myHousehold as jest.Mock).mockResolvedValue({ id: 'h1', name: 'Our place' });
  (households.listMembers as jest.Mock).mockResolvedValue([
    { userId: 'u1', displayName: 'J', role: 'owner' }, { userId: 'u2', displayName: 'Sam', role: 'member' }]);
});

describe('SettingsScreen', () => {
  it('shows the household and its members', async () => {
    await renderWithClient(<SettingsScreen />);
    expect(await screen.findByText('Our place')).toBeTruthy();
    expect(await screen.findByText('J (you), Sam')).toBeTruthy();
  });

  it('creates and shares an invite code', async () => {
    (households.createInvite as jest.Mock).mockResolvedValue('ABC234');
    const share = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' } as any);
    await renderWithClient(<SettingsScreen />);
    await fireEvent.press(await screen.findByText('Invite partner'));
    expect(await screen.findByText('ABC234')).toBeTruthy();
    expect(share).toHaveBeenCalledWith({ message: 'Join our budget with code ABC234' });
  });

  it('signs out', async () => {
    await renderWithClient(<SettingsScreen />);
    await fireEvent.press(await screen.findByText('Sign out'));
    await waitFor(() => expect(auth.signOut).toHaveBeenCalled());
  });
});
