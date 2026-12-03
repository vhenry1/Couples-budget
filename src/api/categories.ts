import { db } from '../lib/neon';
import { unwrap } from '../lib/errors';

export type Category = { id: string; name: string; color: string; sortOrder: number };

export async function listCategories(householdId: string): Promise<Category[]> {
  const rows = unwrap(await db.from('categories').select('id, name, color, sort_order')
    .eq('household_id', householdId).is('archived_at', null).order('sort_order', { ascending: true }));
  return (rows as any[]).map((r) => ({ id: r.id, name: r.name, color: r.color, sortOrder: r.sort_order }));
}

export async function createCategory(householdId: string, name: string, color: string): Promise<Category> {
  const existing = await listCategories(householdId);
  const sortOrder = existing.reduce((m, c) => Math.max(m, c.sortOrder), -1) + 1;
  const row = unwrap(await db.from('categories')
    .insert({ household_id: householdId, name: name.trim(), color, sort_order: sortOrder }).select('id').single()) as any;
  return { id: row.id, name: name.trim(), color, sortOrder };
}

export async function renameCategory(id: string, name: string): Promise<void> {
  unwrap(await db.from('categories').update({ name: name.trim() }).eq('id', id));
}

/** Past expenses keep the category; it disappears from budgets and stops carrying over. */
export async function archiveCategory(id: string): Promise<void> {
  unwrap(await db.from('categories').update({ archived_at: new Date().toISOString() }).eq('id', id));
}
