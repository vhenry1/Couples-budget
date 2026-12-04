/** Bank links and the purchase inbox. Reads go through the Data API (RLS); link/sync/disconnect go to the bank function. */
import { AppError, toAppError, unwrap } from '../lib/errors';
import { bankConfig } from '../lib/config';
import { auth, db } from '../lib/neon';

export type BankAccount = { id: string; name: string; lastFour: string; subtype: string; include: boolean };
export type BankLink = {
  id: string; institutionName: string; ownerName: string; status: 'active' | 'disconnected';
  enrollmentId: string; lastSyncedAt: string | null; lastError: string | null; accounts: BankAccount[];
};
export type InboxItem = {
  id: string; postedOn: string; amountCents: number; merchant: string | null; description: string;
  tellerCategory: string | null; accountName: string; lastFour: string; ownerName: string;
  match: { expenseId: string; spentOn: string; categoryId: string } | null;
};
export type Enrollment = { accessToken: string; enrollmentId: string; institutionName: string };

async function memberNames(householdId: string): Promise<Map<string, string>> {
  const rows = unwrap(await db.from('household_members').select('user_id, display_name').eq('household_id', householdId)) as any[];
  return new Map(rows.map((r) => [r.user_id, r.display_name]));
}

export async function listBankLinks(householdId: string): Promise<BankLink[]> {
  const [links, accounts, names] = await Promise.all([
    db.from('bank_links').select('id, user_id, institution_name, teller_enrollment_id, status, last_synced_at, last_error')
      .eq('household_id', householdId).order('created_at', { ascending: true }).then(unwrap),
    db.from('bank_accounts').select('id, link_id, name, last_four, subtype, include').eq('household_id', householdId).then(unwrap),
    memberNames(householdId),
  ]);
  return (links as any[]).filter((l) => l.status !== 'removed').map((l) => ({
    id: l.id, institutionName: l.institution_name, ownerName: names.get(l.user_id) ?? 'Partner', status: l.status,
    enrollmentId: l.teller_enrollment_id, lastSyncedAt: l.last_synced_at, lastError: l.last_error,
    accounts: (accounts as any[]).filter((a) => a.link_id === l.id)
      .map((a) => ({ id: a.id, name: a.name, lastFour: a.last_four, subtype: a.subtype, include: a.include })),
  }));
}

export async function setAccountIncluded(accountId: string, include: boolean): Promise<void> {
  unwrap(await db.from('bank_accounts').update({ include }).eq('id', accountId));
}

export async function listInbox(householdId: string, status: 'new' | 'skipped'): Promise<InboxItem[]> {
  const [imports, accounts, links, names, matches] = await Promise.all([
    db.from('imported_transactions').select('id, posted_on, amount_cents, merchant, description, teller_category, account_id')
      .eq('household_id', householdId).eq('status', status).order('posted_on', { ascending: false }).then(unwrap),
    db.from('bank_accounts').select('id, name, last_four, link_id').eq('household_id', householdId).then(unwrap),
    db.from('bank_links').select('id, user_id').eq('household_id', householdId).then(unwrap),
    memberNames(householdId),
    status === 'new' ? db.rpc('possible_matches', { p_household: householdId }).then(unwrap) : Promise.resolve([]),
  ]);
  const acc = new Map((accounts as any[]).map((a) => [a.id, a]));
  const owner = new Map((links as any[]).map((l) => [l.id, names.get(l.user_id) ?? 'Partner']));
  const bestMatch = new Map<string, any>();
  for (const m of matches as any[]) if (!bestMatch.has(m.import_id)) bestMatch.set(m.import_id, m); // rows come closest-first
  return (imports as any[]).map((i) => {
    const a = acc.get(i.account_id);
    const m = bestMatch.get(i.id);
    return {
      id: i.id, postedOn: i.posted_on, amountCents: Number(i.amount_cents), merchant: i.merchant, description: i.description,
      tellerCategory: i.teller_category, accountName: a?.name ?? 'Account', lastFour: a?.last_four ?? '', ownerName: owner.get(a?.link_id) ?? 'Partner',
      match: m ? { expenseId: m.expense_id, spentOn: m.spent_on, categoryId: m.category_id } : null,
    };
  });
}

export async function inboxCount(householdId: string): Promise<number> {
  const res = await db.from('imported_transactions').select('id', { count: 'exact', head: true })
    .eq('household_id', householdId).eq('status', 'new');
  if (res.error) throw toAppError(res.error);
  return res.count ?? 0;
}

export const acceptImport = async (id: string, categoryId: string): Promise<string> =>
  unwrap(await db.rpc('accept_import', { p_id: id, p_category: categoryId })) as string;
export const matchImport = async (id: string, expenseId: string): Promise<void> =>
  void unwrap(await db.rpc('match_import', { p_id: id, p_expense: expenseId }));
export const skipImport = async (id: string): Promise<void> => void unwrap(await db.rpc('skip_import', { p_id: id }));
export const unskipImport = async (id: string): Promise<void> => void unwrap(await db.rpc('unskip_import', { p_id: id }));

/** Calls the bank function with the signed-in user's JWT; Teller tokens pass through and are never stored here. */
async function callFunction<T>(path: string, method: 'POST' | 'DELETE', body?: unknown): Promise<T> {
  const cfg = bankConfig();
  if (!cfg) throw new AppError('bank_not_configured', "Bank linking isn't set up yet.");
  const jwt = await auth.getJwt();
  if (!jwt) throw new AppError('not_signed_in', 'Please sign in again.');
  let res: Response;
  try {
    res = await fetch(`${cfg.functionUrl}${path}`, {
      method,
      headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new AppError('teller_unavailable', "Couldn't reach your bank. Try again in a bit.");
  }
  if (!res.ok) {
    const code = ((await res.json().catch(() => null)) as { error?: string } | null)?.error;
    throw toAppError({ message: code === 'unauthorized' ? 'not_signed_in' : code ?? `http_${res.status}` });
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export const linkBank = (e: Enrollment) => callFunction<{ linkId: string; imported: number }>('/links', 'POST', e);
export const syncNow = () => callFunction<{ imported: number }>('/sync', 'POST');
export const disconnectBank = (linkId: string) => callFunction<void>(`/links/${encodeURIComponent(linkId)}`, 'DELETE');
