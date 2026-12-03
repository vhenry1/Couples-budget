import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import * as budget from '../../api/budget';
import * as categories from '../../api/categories';
import * as households from '../../api/households';
import BudgetScreen from '../BudgetScreen';
import { setSelectedMonth } from '../../hooks/useSelectedMonth';
import { renderWithClient } from '../../test/render';

jest.mock('../../lib/neon', () => ({ auth: { getSession: jest.fn(async () => ({ id: 'u1', name: 'J' })) }, db: {} }));
jest.mock('../../api/budget');
jest.mock('../../api/categories');
jest.mock('../../api/households');
jest.mock('expo-router', () => ({ router: { back: jest.fn(), push: jest.fn() } }));

const line = (categoryId: string, name: string, budgetedCents: number): budget.CategoryLine => ({
  categoryId, name, color: '#999', budgetedCents, carriedCents: 0, spentCents: 0, availableCents: budgetedCents });

beforeEach(() => {
  jest.clearAllMocks();
  setSelectedMonth('2026-12-01');
  (households.myHousehold as jest.Mock).mockResolvedValue({ id: 'h1', name: 'Our place' });
  (categories.listCategories as jest.Mock).mockResolvedValue([
    { id: 'groceries', name: 'Groceries', color: '#0f0', sortOrder: 0 }, { id: 'fun', name: 'Fun', color: '#f0a', sortOrder: 1 }]);
  (budget.monthSummary as jest.Mock).mockResolvedValue({
    budgetId: 'b', totalCents: 0, availableCents: 0, spentCents: 0, assignedCents: 0,
    lines: [line('groceries', 'Groceries', 0), line('fun', 'Fun', 0)] });
  (budget.saveMonthBudget as jest.Mock).mockResolvedValue(undefined);
});

describe('BudgetScreen', () => {
  it('saves the month total and category amounts', async () => {
    await renderWithClient(<BudgetScreen />);
    await fireEvent.changeText(await screen.findByLabelText('Monthly total'), '3000');
    await fireEvent.changeText(screen.getByLabelText('Fun amount'), '200');
    await fireEvent.press(screen.getByText('Save budget'));
    await waitFor(() => expect(budget.saveMonthBudget).toHaveBeenCalledWith('h1', '2026-12-01', 300000, { groceries: 0, fun: 20000 }));
  });

  it('shows unassigned money live and warns (without blocking) when over-assigned', async () => {
    await renderWithClient(<BudgetScreen />);
    await fireEvent.changeText(await screen.findByLabelText('Monthly total'), '3000');
    await fireEvent.changeText(screen.getByLabelText('Fun amount'), '200');
    expect(screen.getByText('Unassigned $2,800.00')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('Groceries amount'), '3000');
    expect(screen.getByText('Categories add up to $200.00 more than the total.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save budget' })).toBeEnabled();
  });

  it('adds a category', async () => {
    (categories.createCategory as jest.Mock).mockResolvedValue({ id: 'pets', name: 'Pets', color: '#000', sortOrder: 2 });
    await renderWithClient(<BudgetScreen />);
    await screen.findByLabelText('Fun amount');
    await fireEvent.press(screen.getByText('Edit categories'));
    await fireEvent.changeText(screen.getByLabelText('New category'), 'Pets');
    await fireEvent.press(screen.getByText('Add category'));
    await waitFor(() => expect(categories.createCategory).toHaveBeenCalledWith('h1', 'Pets', expect.stringMatching(/^#/)));
  });

  it('archives a category after confirming', async () => {
    (categories.archiveCategory as jest.Mock).mockResolvedValue(undefined);
    const alert = jest.spyOn(Alert, 'alert').mockImplementation((_t, message, buttons) => {
      expect(message).toMatch('Past expenses keep this category');
      buttons!.find((b) => b.style === 'destructive')!.onPress!();
    });
    await renderWithClient(<BudgetScreen />);
    await screen.findByLabelText('Fun amount');
    await fireEvent.press(screen.getByText('Edit categories'));
    await fireEvent.press(screen.getByLabelText('Archive Fun'));
    expect(alert).toHaveBeenCalled();
    await waitFor(() => expect(categories.archiveCategory).toHaveBeenCalledWith('fun'));
  });

  it('renames a category', async () => {
    (categories.renameCategory as jest.Mock).mockResolvedValue(undefined);
    await renderWithClient(<BudgetScreen />);
    await screen.findByLabelText('Fun amount');
    await fireEvent.press(screen.getByText('Edit categories'));
    const name = screen.getByLabelText('Fun name');
    await fireEvent.changeText(name, 'Date night');
    await fireEvent(name, 'endEditing');
    await waitFor(() => expect(categories.renameCategory).toHaveBeenCalledWith('fun', 'Date night'));
  });

  it('keeps a typed total when category changes refresh the month', async () => {
    (categories.createCategory as jest.Mock).mockResolvedValue({ id: 'pets', name: 'Pets', color: '#000', sortOrder: 2 });
    await renderWithClient(<BudgetScreen />);
    await fireEvent.changeText(await screen.findByLabelText('Monthly total'), '3000');
    await fireEvent.press(screen.getByText('Edit categories'));
    await fireEvent.changeText(screen.getByLabelText('New category'), 'Pets');
    await fireEvent.press(screen.getByText('Add category'));
    await waitFor(() => expect((budget.monthSummary as jest.Mock).mock.calls.length).toBeGreaterThan(1));
    expect(screen.getByLabelText('Monthly total').props.value).toBe('3000');
  });
});
