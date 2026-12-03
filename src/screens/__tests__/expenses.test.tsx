import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { router } from 'expo-router';
import * as expenses from '../../api/expenses';
import * as categories from '../../api/categories';
import * as households from '../../api/households';
import ExpensesScreen from '../ExpensesScreen';
import EditExpenseScreen from '../EditExpenseScreen';
import { setSelectedMonth } from '../../hooks/useSelectedMonth';
import { renderWithClient } from '../../test/render';

jest.mock('../../lib/neon', () => ({ auth: { getSession: jest.fn(async () => ({ id: 'u1', name: 'J' })) }, db: {} }));
jest.mock('../../api/expenses');
jest.mock('../../api/categories');
jest.mock('../../api/households');
jest.mock('expo-router', () => ({ router: { back: jest.fn(), push: jest.fn() }, useLocalSearchParams: () => ({ id: 'e1' }) }));

const e = (o: Partial<expenses.Expense>): expenses.Expense => ({
  id: 'e1', categoryId: 'fun', amountCents: 1250, spentOn: '2026-12-03', note: null, createdBy: 'u1', createdAt: '', ...o,
});

beforeEach(() => {
  jest.clearAllMocks();
  setSelectedMonth('2026-12-01');
  (households.myHousehold as jest.Mock).mockResolvedValue({ id: 'h1', name: 'Our place' });
  (households.listMembers as jest.Mock).mockResolvedValue([
    { userId: 'u1', displayName: 'J', role: 'owner' }, { userId: 'u2', displayName: 'Sam', role: 'member' }]);
  (categories.listCategories as jest.Mock).mockResolvedValue([
    { id: 'groceries', name: 'Groceries', color: '#0f0', sortOrder: 0 }, { id: 'fun', name: 'Fun', color: '#f0a', sortOrder: 1 }]);
});

describe('ExpensesScreen', () => {
  it('lists the month with category, amount and who added it', async () => {
    (expenses.listExpenses as jest.Mock).mockResolvedValue([
      e({ id: 'e1', createdBy: 'u1' }), e({ id: 'e2', categoryId: 'groceries', amountCents: 4300, createdBy: 'u2' })]);
    await renderWithClient(<ExpensesScreen />);
    expect(await screen.findByText('$12.50')).toBeTruthy();
    expect(screen.getByText('$43.00')).toBeTruthy();
    expect(screen.getByText(/You · /)).toBeTruthy();
    expect(screen.getByText(/Sam · /)).toBeTruthy();
    expect(expenses.listExpenses).toHaveBeenCalledWith('h1', '2026-12-01', undefined);
  });

  it('filters by category', async () => {
    (expenses.listExpenses as jest.Mock).mockResolvedValue([e({})]);
    await renderWithClient(<ExpensesScreen />);
    await screen.findByText('$12.50');
    await fireEvent.press(screen.getByRole('button', { name: 'Groceries' }));
    await waitFor(() => expect(expenses.listExpenses).toHaveBeenLastCalledWith('h1', '2026-12-01', 'groceries'));
  });

  it('opens an expense to edit', async () => {
    (expenses.listExpenses as jest.Mock).mockResolvedValue([e({})]);
    await renderWithClient(<ExpensesScreen />);
    await fireEvent.press(await screen.findByText('$12.50'));
    expect(router.push).toHaveBeenCalledWith('/expense/e1');
  });
});

describe('EditExpenseScreen', () => {
  it('deletes after confirming', async () => {
    (expenses.getExpense as jest.Mock).mockResolvedValue(e({}));
    (expenses.deleteExpense as jest.Mock).mockResolvedValue(undefined);
    const alert = jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => {
      buttons!.find((b) => b.style === 'destructive')!.onPress!();
    });
    await renderWithClient(<EditExpenseScreen />);
    await fireEvent.press(await screen.findByText('Delete expense'));
    expect(alert).toHaveBeenCalled();
    await waitFor(() => expect(expenses.deleteExpense).toHaveBeenCalledWith('e1'));
    await waitFor(() => expect(router.back).toHaveBeenCalled());
  });

  it('saves changes', async () => {
    (expenses.getExpense as jest.Mock).mockResolvedValue(e({}));
    (expenses.updateExpense as jest.Mock).mockResolvedValue(undefined);
    await renderWithClient(<EditExpenseScreen />);
    const amount = await screen.findByLabelText('Amount');
    expect(amount.props.value).toBe('12.50');
    await fireEvent.changeText(amount, '20');
    await fireEvent.press(screen.getByText('Groceries'));
    await fireEvent.press(screen.getByText('Save changes'));
    await waitFor(() => expect(expenses.updateExpense).toHaveBeenCalledWith('e1',
      { amountCents: 2000, categoryId: 'groceries', spentOn: '2026-12-03', note: null }));
  });
});
