import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import * as budget from '../../api/budget';
import * as households from '../../api/households';
import * as bank from '../../api/bank';
import { router } from 'expo-router';
import HomeScreen from '../HomeScreen';
import { setSelectedMonth } from '../../hooks/useSelectedMonth';
import { renderWithClient } from '../../test/render';

jest.mock('../../lib/neon', () => ({ auth: { getSession: jest.fn(async () => ({ id: 'u1', name: 'J' })) }, db: {} }));
jest.mock('../../api/budget');
jest.mock('../../api/households');
jest.mock('../../api/bank');
jest.mock('../../lib/config', () => ({ bankConfig: () => ({ tellerApplicationId: 'a', tellerEnv: 'sandbox', functionUrl: 'https://f' }) }));
jest.mock('expo-router', () => ({ router: { push: jest.fn() }, Stack: { Screen: () => null } }));
const api = budget as jest.Mocked<typeof budget>;

const line = (o: Partial<budget.CategoryLine>): budget.CategoryLine => ({
  categoryId: 'c', name: 'Fun', color: '#f0a', budgetedCents: 20000, carriedCents: 0, spentCents: 0, availableCents: 20000, ...o,
});
const summary = (o: Partial<budget.MonthSummary> = {}): budget.MonthSummary => ({
  budgetId: 'b', totalCents: 300000, availableCents: 300000, spentCents: 124000, assignedCents: 300000,
  lines: [line({ categoryId: 'fun', carriedCents: 5000, availableCents: 25000, spentCents: 18000 })], ...o,
});

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] }).setSystemTime(new Date(2026, 11, 3, 12));
  setSelectedMonth('2026-12-01');
  (households.myHousehold as jest.Mock).mockResolvedValue({ id: 'h1', name: 'Our place' });
  (bank.inboxCount as jest.Mock).mockResolvedValue(0);
});
afterEach(() => jest.useRealTimers());

describe('HomeScreen', () => {
  it('shows spent of total and what is left', async () => {
    api.monthSummary.mockResolvedValue(summary());
    await renderWithClient(<HomeScreen />);
    expect(await screen.findByText('$1,240.00 of $3,000.00')).toBeTruthy();
    expect(screen.getByText('$1,760.00 left')).toBeTruthy();
    expect(screen.getByText('December 2026')).toBeTruthy();
    expect(api.monthSummary).toHaveBeenCalledWith('h1', '2026-12-01');
  });

  it('explains carried-over money', async () => {
    api.monthSummary.mockResolvedValue(summary());
    await renderWithClient(<HomeScreen />);
    expect(await screen.findByText('+$50.00 from Nov')).toBeTruthy();
    expect(screen.getByText('$180.00 / $250.00')).toBeTruthy();
  });

  it('flags an overspent category', async () => {
    api.monthSummary.mockResolvedValue(summary({
      lines: [line({ categoryId: 'fun', carriedCents: -2000, availableCents: 18000, spentCents: 20000 })] }));
    await renderWithClient(<HomeScreen />);
    expect(await screen.findByText('-$20.00 from Nov')).toBeTruthy();
    expect(screen.getByLabelText(/Fun.*over budget/)).toBeTruthy();
    expect(screen.getByText('$20.00 over')).toBeTruthy();
  });

  it('shows unassigned money', async () => {
    api.monthSummary.mockResolvedValue(summary({ assignedCents: 250000 }));
    await renderWithClient(<HomeScreen />);
    expect(await screen.findByText('Unassigned $500.00')).toBeTruthy();
  });

  it('warns when categories add up to more than the total', async () => {
    api.monthSummary.mockResolvedValue(summary({ assignedCents: 310000 }));
    await renderWithClient(<HomeScreen />);
    expect(await screen.findByText("Categories add up to $100.00 more than this month's total.")).toBeTruthy();
  });

  it('prompts to set a budget for an empty month', async () => {
    api.monthSummary.mockResolvedValue(summary({ totalCents: 0, availableCents: 0, spentCents: 0, assignedCents: 0, lines: [] }));
    await renderWithClient(<HomeScreen />);
    expect(await screen.findByText("Set this month's budget")).toBeTruthy();
  });

  it('moves between months', async () => {
    api.monthSummary.mockResolvedValue(summary());
    await renderWithClient(<HomeScreen />);
    await screen.findByText('December 2026');
    await fireEvent.press(screen.getByLabelText('Next month'));
    expect(await screen.findByText('January 2027')).toBeTruthy();
    await waitFor(() => expect(api.monthSummary).toHaveBeenLastCalledWith('h1', '2027-01-01'));
  });

  it('shows the review banner with the count and opens the inbox', async () => {
    api.monthSummary.mockResolvedValue(summary());
    (bank.inboxCount as jest.Mock).mockResolvedValue(3);
    await renderWithClient(<HomeScreen />);
    await fireEvent.press(await screen.findByText('3 purchases to review'));
    expect(router.push).toHaveBeenCalledWith('/inbox');
  });

  it('uses the singular for one purchase', async () => {
    api.monthSummary.mockResolvedValue(summary());
    (bank.inboxCount as jest.Mock).mockResolvedValue(1);
    await renderWithClient(<HomeScreen />);
    expect(await screen.findByText('1 purchase to review')).toBeTruthy();
  });

  it('hides the banner when nothing is waiting', async () => {
    api.monthSummary.mockResolvedValue(summary());
    await renderWithClient(<HomeScreen />);
    await screen.findByText('$1,240.00 of $3,000.00');
    await waitFor(() => expect(bank.inboxCount).toHaveBeenCalled());
    expect(screen.queryByText(/to review/)).toBeNull();
  });
});
