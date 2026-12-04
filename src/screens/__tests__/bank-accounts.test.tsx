import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import * as bank from '../../api/bank';
import * as households from '../../api/households';
import BankAccountsScreen from '../BankAccountsScreen';
import { buildConnectHtml, parseConnectMessage } from '../../components/TellerConnect';
import { renderWithClient } from '../../test/render';

jest.mock('../../lib/neon', () => ({ auth: { getSession: jest.fn(async () => ({ id: 'u1', name: 'J' })) }, db: {} }));
jest.mock('../../api/bank');
jest.mock('../../api/households');
jest.mock('../../lib/config', () => ({ bankConfig: () => ({ tellerApplicationId: 'app_1', tellerEnv: 'sandbox', functionUrl: 'https://f' }) }));
jest.mock('react-native-webview', () => ({ WebView: (props: any) => { (globalThis as any).__webview = props; return null; } }));
jest.mock('expo-router', () => ({ router: { back: jest.fn(), push: jest.fn() } }));

const api = bank as jest.Mocked<typeof bank>;
const link = (o: Partial<bank.BankLink> = {}): bank.BankLink => ({
  id: 'l1', institutionName: 'Chase', ownerName: 'Sam', status: 'active', enrollmentId: 'enr_1',
  lastSyncedAt: new Date(Date.now() - 2 * 3600_000).toISOString(), lastError: null,
  accounts: [{ id: 'acc_1', name: 'Checking', lastFour: '1234', subtype: 'checking', include: true }], ...o,
});
const webview = () => (globalThis as any).__webview;

beforeEach(() => {
  jest.clearAllMocks();
  (globalThis as any).__webview = undefined;
  (households.myHousehold as jest.Mock).mockResolvedValue({ id: 'h1', name: 'Our place' });
  api.listBankLinks.mockResolvedValue([link()]);
});

describe('BankAccountsScreen', () => {
  it('lists links with owner, account toggles and sync status', async () => {
    await renderWithClient(<BankAccountsScreen />);
    expect(await screen.findByText('Chase')).toBeTruthy();
    expect(screen.getByText("Sam's · Synced 2 hours ago")).toBeTruthy();
    expect(screen.getByText('Checking ••1234')).toBeTruthy();
    expect(screen.getByLabelText('Include Checking').props.value).toBe(true);
  });

  it('shows Needs reconnecting for a disconnected link', async () => {
    api.listBankLinks.mockResolvedValue([link({ status: 'disconnected', lastError: 'Your bank needs you to sign in again.' })]);
    await renderWithClient(<BankAccountsScreen />);
    expect(await screen.findByText('Needs reconnecting')).toBeTruthy();
    expect(screen.getByText('Your bank needs you to sign in again.')).toBeTruthy();
  });

  it('toggling an account calls setAccountIncluded', async () => {
    api.setAccountIncluded.mockResolvedValue();
    await renderWithClient(<BankAccountsScreen />);
    await fireEvent(await screen.findByLabelText('Include Checking'), 'valueChange', false);
    await waitFor(() => expect(api.setAccountIncluded).toHaveBeenCalledWith('acc_1', false));
  });

  it('a success message from Teller Connect calls linkBank with the enrollment and closes the modal', async () => {
    api.linkBank.mockResolvedValue({ linkId: 'l2', imported: 4 });
    await renderWithClient(<BankAccountsScreen />);
    await fireEvent.press(await screen.findByText('Connect a bank'));
    expect(webview()).toBeTruthy();
    expect(screen.getByText('Cancel')).toBeTruthy();
    await act(async () => webview().onMessage({ nativeEvent: { data: JSON.stringify(
      { type: 'success', accessToken: 'tok_1', enrollmentId: 'enr_2', institutionName: 'Wells Fargo' }), url: 'https://teller.io/' } }));
    await waitFor(() => expect(api.linkBank).toHaveBeenCalledWith({ accessToken: 'tok_1', enrollmentId: 'enr_2', institutionName: 'Wells Fargo' }));
    await waitFor(() => expect(screen.queryByText('Cancel')).toBeNull());
  });

  it('ignores malformed WebView messages', () => {
    expect(parseConnectMessage('not json')).toBeNull();
    expect(parseConnectMessage(JSON.stringify({ type: 'success', accessToken: 5 }))).toBeNull();
    expect(parseConnectMessage(JSON.stringify({ type: 'pwned' }))).toBeNull();
    expect(parseConnectMessage(JSON.stringify({ type: 'exit' }))).toEqual({ type: 'exit' });
  });

  it('puts settings into the Connect page as data, not code', () => {
    const html = buildConnectHtml({ applicationId: "app'</script><script>alert(1)", environment: 'sandbox' });
    expect(html).toContain('https://cdn.teller.io/connect/connect.js');
    expect(html).not.toContain('</script><script>alert(1)');
    expect(html).toContain('"products":["transactions"]');
    expect(html).toContain('"selectAccount":"multiple"');
  });

  it('disconnect asks for confirmation first', async () => {
    api.disconnectBank.mockResolvedValue();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => {
      buttons!.find((b) => b.style === 'destructive')!.onPress!();
    });
    await renderWithClient(<BankAccountsScreen />);
    await fireEvent.press(await screen.findByText('Disconnect'));
    expect(alert).toHaveBeenCalled();
    await waitFor(() => expect(api.disconnectBank).toHaveBeenCalledWith('l1'));
  });

  it('Reconnect opens Teller Connect in repair mode for that enrollment', async () => {
    api.listBankLinks.mockResolvedValue([link({ status: 'disconnected' })]);
    await renderWithClient(<BankAccountsScreen />);
    await fireEvent.press(await screen.findByText('Reconnect'));
    expect(webview().source.html).toContain('"enrollmentId":"enr_1"');
  });

  it('Sync now asks the function to sync', async () => {
    api.syncNow.mockResolvedValue({ imported: 2 });
    await renderWithClient(<BankAccountsScreen />);
    await fireEvent.press(await screen.findByText('Sync now'));
    await waitFor(() => expect(api.syncNow).toHaveBeenCalled());
  });

  it('shows a sync problem on an active bank', async () => {
    api.listBankLinks.mockResolvedValue([link({ lastError: "Couldn't reach your bank. Try again in a bit." })]);
    await renderWithClient(<BankAccountsScreen />);
    expect(await screen.findByText("Couldn't reach your bank. Try again in a bit.")).toBeTruthy();
    expect(screen.queryByText('Needs reconnecting')).toBeNull();
  });

  it('only accepts Teller Connect messages from the Teller page', async () => {
    api.linkBank.mockResolvedValue({ linkId: 'l2', imported: 0 });
    await renderWithClient(<BankAccountsScreen />);
    await fireEvent.press(await screen.findByText('Connect a bank'));
    const msg = JSON.stringify({ type: 'success', accessToken: 'tok_x', enrollmentId: 'enr_x', institutionName: 'Evil' });
    await act(async () => webview().onMessage({ nativeEvent: { data: msg, url: 'https://evil.example/page' } }));
    expect(api.linkBank).not.toHaveBeenCalled();
    await act(async () => webview().onMessage({ nativeEvent: { data: msg, url: 'https://teller.io/' } }));
    await waitFor(() => expect(api.linkBank).toHaveBeenCalled());
  });
});
