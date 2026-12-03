/**
 * Tables only. RLS, grants and functions live in the custom SQL migrations
 * (0001_security.sql, 0002_budget_fns.sql). The app never imports this file.
 */
import { sql } from 'drizzle-orm';
import {
  bigint, check, date, foreignKey, index, integer, pgTable, primaryKey, text, timestamp, unique, uniqueIndex, uuid,
} from 'drizzle-orm/pg-core';

const id = () => uuid('id').primaryKey().defaultRandom();
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const cents = (name: string) => bigint(name, { mode: 'number' });

export const households = pgTable('households', {
  id: id(),
  name: text('name').notNull(),
  createdBy: text('created_by').notNull(),
  createdAt: createdAt(),
});

export const householdMembers = pgTable('household_members', {
  householdId: uuid('household_id').notNull().references(() => households.id, { onDelete: 'cascade' }),
  userId: text('user_id').notNull(),
  displayName: text('display_name').notNull(),
  role: text('role').notNull(),
  joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.householdId, t.userId] }),
  uniqueIndex('household_members_one_household_per_user').on(t.userId),
  check('household_members_role_check', sql`${t.role} in ('owner', 'member')`),
]);

export const householdInvites = pgTable('household_invites', {
  code: text('code').primaryKey(),
  householdId: uuid('household_id').notNull().references(() => households.id, { onDelete: 'cascade' }),
  createdBy: text('created_by').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedBy: text('used_by'),
  usedAt: timestamp('used_at', { withTimezone: true }),
});

export const categories = pgTable('categories', {
  id: id(),
  householdId: uuid('household_id').notNull().references(() => households.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  color: text('color').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
  archivedAt: timestamp('archived_at', { withTimezone: true }),
}, (t) => [unique('categories_household_id_id').on(t.householdId, t.id)]);

export const monthlyBudgets = pgTable('monthly_budgets', {
  id: id(),
  householdId: uuid('household_id').notNull().references(() => households.id, { onDelete: 'cascade' }),
  month: date('month').notNull(),
  totalCents: cents('total_cents').notNull().default(0),
}, (t) => [
  unique('monthly_budgets_household_month').on(t.householdId, t.month),
  check('monthly_budgets_first_of_month', sql`extract(day from ${t.month}) = 1`),
  check('monthly_budgets_total_nonneg', sql`${t.totalCents} >= 0`),
]);

export const categoryBudgets = pgTable('category_budgets', {
  monthlyBudgetId: uuid('monthly_budget_id').notNull().references(() => monthlyBudgets.id, { onDelete: 'cascade' }),
  categoryId: uuid('category_id').notNull().references(() => categories.id, { onDelete: 'cascade' }),
  amountCents: cents('amount_cents').notNull(),
}, (t) => [
  primaryKey({ columns: [t.monthlyBudgetId, t.categoryId] }),
  check('category_budgets_amount_nonneg', sql`${t.amountCents} >= 0`),
]);

export const expenses = pgTable('expenses', {
  id: id(),
  householdId: uuid('household_id').notNull().references(() => households.id, { onDelete: 'cascade' }),
  categoryId: uuid('category_id').notNull(),
  amountCents: cents('amount_cents').notNull(),
  spentOn: date('spent_on').notNull(),
  note: text('note'),
  createdBy: text('created_by').notNull().default(sql`auth.user_id()`),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [
  foreignKey({ name: 'expenses_category_same_household', columns: [t.householdId, t.categoryId], foreignColumns: [categories.householdId, categories.id] }),
  check('expenses_amount_positive', sql`${t.amountCents} > 0`),
  index('expenses_household_spent_on').on(t.householdId, t.spentOn),
]);
