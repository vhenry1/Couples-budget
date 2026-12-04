import { fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import * as bank from '../../api/bank';
import * as categories from '../../api/categories';
import * as households from '../../api/households';
import { AppError } from '../../lib/errors';
import InboxScreen from '../InboxScreen';
import { renderWithClient } from '../../test/render';

jest.mock('../../lib/neon', () => ({ auth: { getSession: jest.fn(async () => ({ id: 'u1', name: 'J' })) }, db: {} }));
jest.mock('../../api/bank');
jest.mock('../../api/categories');
jest.mock('../../api/households');
jest.mock('../../api/budget');
jest.mock('../../lib/config', () => ({ bankConfig: () => ({ tellerApplicationId: 'a', tellerEnv: 'sandbox', functionUrl: 'https://f' }) }));
jest.mock('expo-router', () => ({ router: { back: jest.fn(), push: jest.fn() } }));

const api = bank as jest.Mocked<typeof bank>;
const item = (o: Partial<bank.InboxItem> = {}): bank.InboxItem => ({
  id: 'i1', postedOn: '2026-12-05', amountCents: 4210, merchant: "Trader Joe's", description: 'POS TRADER JOES',
  tellerCategory: 'groceries', accountName: 'Visa', lastFour: '9999', ownerName: 'Sam', match: null, ...o,
});

beforeEach(() => {
  jest.clearAllMocks();
  (households.myHousehold as jest.Mock).mockResolvedValue({ id: 'h1', name: 'Our place' });
  (categories.listCategories as jest.Mock).mockResolvedValue([
    { id: 'groceries', name: 'Groceries', color: '#0f0', sortOrder: 0 }, { id: 'fun', name: 'Fun', color: '#f0a', sortOrder: 1 }]);
  api.listInbox.mockImplementation(async (_h, status) => (status === 'new' ? [item()] : [item({ id: 'i9', merchant: 'Netflix' })]));
});

describe('InboxScreen', () => {
  it('labels each purchase with account and owner', async () => {
    await renderWithClient(<InboxScreen />);
    expect(await screen.findByText("Trader Joe's")).toBeTruthy();
    expect(screen.getByText('$42.10')).toBeTruthy();
    expect(screen.getByText('Visa ••9999 · Sam · Dec 5')).toBeTruthy();
  });

  it('accepts a purchase with one tap on a category', async () => {
    api.acceptImport.mockResolvedValue('e1');
    await renderWithClient(<InboxScreen />);
    await screen.findByText("Trader Joe's");
    await fireEvent.press(screen.getByText('Groceries'));
    await waitFor(() => expect(api.acceptImport).toHaveBeenCalledWith('i1', 'groceries'));
    await waitFor(() => expect(api.listInbox.mock.calls.filter(([, s]) => s === 'new').length).toBeGreaterThan(1));
  });

  it('skips a purchase and shows it under Skipped with Undo', async () => {
    api.skipImport.mockResolvedValue();
    api.unskipImport.mockResolvedValue();
    await renderWithClient(<InboxScreen />);
    await fireEvent.press(await screen.findByText('Skip'));
    await waitFor(() => expect(api.skipImport).toHaveBeenCalledWith('i1'));
    await fireEvent.press(screen.getByText('Skipped'));
    expect(await screen.findByText('Netflix')).toBeTruthy();
    await fireEvent.press(screen.getByText('Undo'));
    await waitFor(() => expect(api.unskipImport).toHaveBeenCalledWith('i9'));
  });

  it('offers Already logged when there is a possible match', async () => {
    api.listInbox.mockResolvedValue([item({ match: { expenseId: 'e7', spentOn: '2026-12-03', categoryId: 'groceries' } })]);
    api.matchImport.mockResolvedValue();
    await renderWithClient(<InboxScreen />);
    expect(await screen.findByText('Looks like an expense already logged on Dec 3')).toBeTruthy();
    await fireEvent.press(screen.getByText('Already logged'));
    await waitFor(() => expect(api.matchImport).toHaveBeenCalledWith('i1', 'e7'));
  });

  it('shows Your partner already sorted this one on already_decided and refreshes', async () => {
    api.acceptImport.mockRejectedValue(new AppError('already_decided', 'Your partner already sorted this one.'));
    await renderWithClient(<InboxScreen />);
    await screen.findByText("Trader Joe's");
    await fireEvent.press(screen.getByText('Fun'));
    expect(await screen.findByText('Your partner already sorted this one.')).toBeTruthy();
    await waitFor(() => expect(api.listInbox.mock.calls.filter(([, s]) => s === 'new').length).toBeGreaterThan(1));
  });

  it('says all caught up when nothing is waiting', async () => {
    api.listInbox.mockResolvedValue([]);
    await renderWithClient(<InboxScreen />);
    expect(await screen.findByText('All caught up.')).toBeTruthy();
  });

  it('uses the bank description when there is no merchant name', async () => {
    api.listInbox.mockResolvedValue([item({ merchant: null })]);
    await renderWithClient(<InboxScreen />);
    expect(await screen.findByText('POS TRADER JOES')).toBeTruthy();
  });
});
