import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import * as expenses from '../../api/expenses';
import * as categories from '../../api/categories';
import * as households from '../../api/households';
import AddExpenseScreen from '../AddExpenseScreen';
import { renderWithClient } from '../../test/render';

jest.mock('../../lib/neon', () => ({ auth: { getSession: jest.fn(async () => ({ id: 'u1', name: 'J' })) }, db: {} }));
jest.mock('../../api/expenses');
jest.mock('../../api/categories');
jest.mock('../../api/households');
jest.mock('expo-router', () => ({ router: { back: jest.fn(), push: jest.fn() } }));

beforeEach(() => {
  jest.clearAllMocks();
  (households.myHousehold as jest.Mock).mockResolvedValue({ id: 'h1', name: 'Our place' });
  (categories.listCategories as jest.Mock).mockResolvedValue([
    { id: 'groceries', name: 'Groceries', color: '#0f0', sortOrder: 0 },
    { id: 'fun', name: 'Fun', color: '#f0a', sortOrder: 1 },
  ]);
  (expenses.addExpense as jest.Mock).mockResolvedValue(undefined);
});

const key = (k: string) => fireEvent.press(screen.getByLabelText(`Key ${k}`));

describe('AddExpenseScreen', () => {
  it('logs an expense with keypad, category chip, and save', async () => {
    await renderWithClient(<AddExpenseScreen />);
    await screen.findByText('Fun');
    for (const k of ['1', '2', '.', '5']) await key(k);
    expect(screen.getByText('$12.5')).toBeTruthy();
    await fireEvent.press(screen.getByText('Fun'));
    await fireEvent.press(screen.getByText('Save'));
    await waitFor(() => expect(router.back).toHaveBeenCalled());
    expect(expenses.addExpense).toHaveBeenCalledTimes(1);
    expect(expenses.addExpense).toHaveBeenCalledWith('h1', { categoryId: 'fun', amountCents: 1250, spentOn: undefined, note: undefined });
  });

  it('keeps Save disabled until there is an amount and a category', async () => {
    await renderWithClient(<AddExpenseScreen />);
    await screen.findByText('Fun');
    const save = () => screen.getByRole('button', { name: 'Save' });
    expect(save()).toBeDisabled();
    await key('5');
    expect(save()).toBeDisabled();
    await fireEvent.press(screen.getByText('Fun'));
    expect(save()).toBeEnabled();
  });

  it('shows no error while typing $0.50', async () => {
    await renderWithClient(<AddExpenseScreen />);
    await screen.findByText('Fun');
    await fireEvent.press(screen.getByText('Fun'));
    for (const k of ['0', '.', '5']) {
      await key(k);
      expect(screen.queryByRole('alert')).toBeNull();
    }
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
  });

  it('keeps Save disabled for a $0 amount', async () => {
    await renderWithClient(<AddExpenseScreen />);
    await screen.findByText('Fun');
    await fireEvent.press(screen.getByText('Fun'));
    await key('0');
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('allows at most two decimal places on the keypad', async () => {
    await renderWithClient(<AddExpenseScreen />);
    await screen.findByText('Fun');
    for (const k of ['3', '.', '4', '5', '6']) await key(k);
    expect(screen.getByText('$3.45')).toBeTruthy();
    await key('⌫');
    expect(screen.getByText('$3.4')).toBeTruthy();
  });

  it('hides date and note under More', async () => {
    await renderWithClient(<AddExpenseScreen />);
    await screen.findByText('Fun');
    expect(screen.queryByLabelText('Note')).toBeNull();
    await fireEvent.press(screen.getByText('More'));
    await fireEvent.changeText(screen.getByLabelText('Note'), 'Movie night');
    await fireEvent.changeText(screen.getByLabelText('Date'), '2026-12-01');
    await key('9');
    await fireEvent.press(screen.getByText('Fun'));
    await fireEvent.press(screen.getByText('Save'));
    await waitFor(() => expect(expenses.addExpense).toHaveBeenCalledWith('h1',
      { categoryId: 'fun', amountCents: 900, spentOn: '2026-12-01', note: 'Movie night' }));
  });
});
