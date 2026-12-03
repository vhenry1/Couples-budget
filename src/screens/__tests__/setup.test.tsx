import { fireEvent, screen } from '@testing-library/react-native';
import { AppError } from '../../lib/errors';
import * as households from '../../api/households';
import SetupScreen from '../SetupScreen';
import { renderWithClient } from '../../test/render';

jest.mock('../../lib/neon', () => ({ auth: { getSession: jest.fn(async () => ({ id: 'u1', name: 'J', email: 'j@x.com' })) }, db: {} }));
jest.mock('../../api/households');
const api = households as jest.Mocked<typeof households>;

describe('SetupScreen', () => {
  it('shows a friendly message for a bad invite code', async () => {
    api.joinHousehold.mockRejectedValue(new AppError('invalid_code', "That code didn't work — ask your partner for a new one."));
    await renderWithClient(<SetupScreen />);
    await screen.findByText("Welcome, J!");
    await fireEvent.press(screen.getByText("Join my partner"));
    await fireEvent.changeText(screen.getByLabelText('Invite code'), 'zzz999');
    await fireEvent.press(screen.getByText('Join'));
    expect(await screen.findByText("That code didn't work — ask your partner for a new one.")).toBeTruthy();
    expect(api.joinHousehold).toHaveBeenCalledWith('zzz999', 'J');
  });

  it('creates a household and shows the invite code to share', async () => {
    api.createHousehold.mockResolvedValue('h1');
    api.createInvite.mockResolvedValue('ABC234');
    await renderWithClient(<SetupScreen />);
    await screen.findByText("Welcome, J!");
    await fireEvent.press(screen.getByText("Start our budget"));
    await fireEvent.changeText(screen.getByLabelText('Household name'), 'Our place');
    await fireEvent.press(screen.getByText('Create'));
    expect(await screen.findByText('ABC234')).toBeTruthy();
    expect(api.createHousehold).toHaveBeenCalledWith('Our place', 'J');
    expect(screen.getByText('Share code')).toBeTruthy();
  });
});
