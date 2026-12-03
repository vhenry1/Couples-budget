import { db } from '../lib/neon';
import { unwrap } from '../lib/errors';

export type Household = { id: string; name: string };
export type Member = { userId: string; displayName: string; role: 'owner' | 'member' };

export const DEFAULT_CATEGORIES = [
  { name: 'Groceries', color: '#7BC47F' },
  { name: 'Rent', color: '#6C9BD2' },
  { name: 'Bills', color: '#E0A458' },
  { name: 'Fun', color: '#E57AA8' },
  { name: 'Other', color: '#A99CD9' },
];

/** RLS only returns the caller's own household. */
export async function myHousehold(): Promise<Household | null> {
  const rows = unwrap(await db.from('households').select('id, name').limit(1));
  return (rows as Household[])[0] ?? null;
}

export async function listMembers(householdId: string): Promise<Member[]> {
  const rows = unwrap(await db.from('household_members').select('user_id, display_name, role').eq('household_id', householdId));
  return (rows as any[]).map((r) => ({ userId: r.user_id, displayName: r.display_name, role: r.role }));
}

/** Creates the household (caller becomes owner) with the starter categories. */
export async function createHousehold(name: string, displayName: string): Promise<string> {
  const id = unwrap(await db.rpc('create_household', { p_name: name, p_display_name: displayName })) as string;
  unwrap(await db.from('categories').insert(
    DEFAULT_CATEGORIES.map((c, i) => ({ household_id: id, name: c.name, color: c.color, sort_order: i }))));
  return id;
}

export async function joinHousehold(code: string, displayName: string): Promise<string> {
  return unwrap(await db.rpc('join_household', { p_code: code, p_display_name: displayName })) as string;
}

export async function createInvite(): Promise<string> {
  return unwrap(await db.rpc('create_invite')) as string;
}
