import { router } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, Text, View } from 'react-native';
import { CategoryChips } from '../components/CategoryChips';
import { colors, space } from '../components/theme';
import { ErrorText, Muted } from '../components/ui';
import { useCategories } from '../hooks/useCategories';
import { useExpenses } from '../hooks/useExpenses';
import { useHousehold, useMembers } from '../hooks/useHousehold';
import { useSelectedMonth } from '../hooks/useSelectedMonth';
import { useSession } from '../hooks/useSession';
import { monthLabel } from '../lib/dates';
import { formatCents } from '../lib/money';

const ALL = 'all';

export default function ExpensesScreen() {
  const session = useSession();
  const household = useHousehold();
  const hid = household.data?.id;
  const [month] = useSelectedMonth();
  const [filter, setFilter] = useState(ALL);
  const categories = useCategories(hid);
  const members = useMembers(hid);
  const list = useExpenses(hid, month, filter === ALL ? undefined : filter);

  const catName = (id: string) => categories.data?.find((c) => c.id === id)?.name ?? 'Archived category';
  const who = (userId: string) =>
    userId === session.data?.id ? 'You' : members.data?.find((m) => m.userId === userId)?.displayName ?? 'Partner';
  const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

  return (
    <FlatList
      style={{ backgroundColor: colors.bg }}
      contentContainerStyle={{ padding: space(5), gap: space(2) }}
      data={list.data ?? []}
      keyExtractor={(e) => e.id}
      onRefresh={() => { void list.refetch(); }}
      refreshing={list.isRefetching}
      ListHeaderComponent={
        <View style={{ gap: space(3), marginBottom: space(2) }}>
          <Muted>{monthLabel(month)}</Muted>
          <CategoryChips items={[{ id: ALL, name: 'All' }, ...(categories.data ?? [])]} selected={filter} onSelect={setFilter} />
          {list.isPending && <ActivityIndicator />}
          <ErrorText error={list.error} />
        </View>
      }
      ListEmptyComponent={list.isPending ? undefined : <Muted>No expenses yet.</Muted>}
      renderItem={({ item }) => (
        <Pressable
          accessibilityRole="button"
          onPress={() => router.push(`/expense/${item.id}`)}
          style={{ backgroundColor: colors.card, borderRadius: 12, padding: space(3.5), borderWidth: 1, borderColor: colors.border,
            flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View style={{ gap: 2, flexShrink: 1 }}>
            <Text style={{ fontSize: 16, fontWeight: '600', color: colors.text }}>{catName(item.categoryId)}</Text>
            <Text style={{ fontSize: 13, color: colors.muted }}>
              {who(item.createdBy)} · {day(item.spentOn)}{item.note ? ` · ${item.note}` : ''}
            </Text>
          </View>
          <Text style={{ fontSize: 17, fontWeight: '600', color: colors.text }}>{formatCents(item.amountCents)}</Text>
        </Pressable>
      )}
    />
  );
}
