import { router } from 'expo-router';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { CategoryLine } from '../api/budget';
import { MonthSwitcher } from '../components/MonthSwitcher';
import { ProgressBar } from '../components/ProgressBar';
import { colors, space } from '../components/theme';
import { Button, Card, ErrorText, Muted } from '../components/ui';
import { useInboxCount } from '../hooks/useBank';
import { useHousehold } from '../hooks/useHousehold';
import { useMonth } from '../hooks/useMonth';
import { useSelectedMonth } from '../hooks/useSelectedMonth';
import { addMonths, monthLabel } from '../lib/dates';
import { formatCents } from '../lib/money';

function CategoryRow({ line, prevMonthShort }: { line: CategoryLine; prevMonthShort: string }) {
  const left = line.availableCents - line.spentCents;
  const over = left < 0;
  return (
    <View
      accessible
      accessibilityLabel={`${line.name}: ${formatCents(line.spentCents)} spent of ${formatCents(line.availableCents)}${over ? ', over budget' : ''}`}
      style={{ gap: space(1.5) }}>
      <View style={styles.row}>
        <Text style={styles.catName}>{line.name}</Text>
        <Text style={styles.catAmount}>{formatCents(line.spentCents)} / {formatCents(line.availableCents)}</Text>
      </View>
      <ProgressBar spent={line.spentCents} available={line.availableCents} color={line.color} />
      <View style={styles.row}>
        <Text style={styles.small}>
          {line.carriedCents !== 0 ? `${line.carriedCents > 0 ? '+' : ''}${formatCents(line.carriedCents)} from ${prevMonthShort}` : ' '}
        </Text>
        <Text style={[styles.small, over && { color: colors.danger, fontWeight: '600' }]}>
          {over ? `${formatCents(-left)} over` : `${formatCents(left)} left`}
        </Text>
      </View>
    </View>
  );
}

export default function HomeScreen() {
  const household = useHousehold();
  const [month, setMonth] = useSelectedMonth();
  const summary = useMonth(household.data?.id, month);
  const toReview = useInboxCount(household.data?.id).data ?? 0;
  const s = summary.data;
  const prevShort = monthLabel(addMonths(month, -1)).slice(0, 3);
  const empty = s && s.totalCents === 0 && s.lines.every((l) => l.budgetedCents === 0 && l.carriedCents === 0);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView
        contentContainerStyle={{ padding: space(5), gap: space(4), paddingBottom: 120 }}
        refreshControl={<RefreshControl refreshing={summary.isRefetching} onRefresh={() => { void summary.refetch(); }} />}>
        <MonthSwitcher month={month} onChange={setMonth} />
        {toReview > 0 && (
          <Pressable accessibilityRole="button" onPress={() => router.push('/inbox')}
            style={{ backgroundColor: colors.primary, borderRadius: 12, padding: space(3.5), flexDirection: 'row', justifyContent: 'space-between' }}>
            <Text style={{ color: colors.primaryText, fontSize: 16, fontWeight: '600' }}>
              {toReview} {toReview === 1 ? 'purchase' : 'purchases'} to review
            </Text>
            <Text style={{ color: colors.primaryText, fontSize: 16 }}>›</Text>
          </Pressable>
        )}
        {summary.isPending && <ActivityIndicator />}
        <ErrorText error={summary.error} />
        {s && (
          <>
            <Card>
              <Text style={styles.big}>{formatCents(s.spentCents)} of {formatCents(s.availableCents)}</Text>
              <ProgressBar spent={s.spentCents} available={s.availableCents} />
              <Text style={[styles.left, s.spentCents > s.availableCents && { color: colors.danger }]}>
                {s.spentCents > s.availableCents
                  ? `${formatCents(s.spentCents - s.availableCents)} over`
                  : `${formatCents(s.availableCents - s.spentCents)} left`}
              </Text>
              {s.assignedCents < s.totalCents && <Muted>Unassigned {formatCents(s.totalCents - s.assignedCents)}</Muted>}
              {s.assignedCents > s.totalCents && (
                <Text style={{ color: colors.warning }}>
                  Categories add up to {formatCents(s.assignedCents - s.totalCents)} more than this month's total.
                </Text>
              )}
            </Card>
            {empty ? (
              <Card>
                <Muted>No budget for {monthLabel(month)} yet.</Muted>
                <Button title="Set this month's budget" onPress={() => router.push('/budget')} />
              </Card>
            ) : (
              <Card>
                {s.lines.map((l) => <CategoryRow key={l.categoryId} line={l} prevMonthShort={prevShort} />)}
              </Card>
            )}
            <View style={styles.links}>
              <Button title="See all expenses" kind="secondary" onPress={() => router.push('/expenses')} />
              <Button title="Edit budget" kind="secondary" onPress={() => router.push('/budget')} />
            </View>
          </>
        )}
      </ScrollView>
      <Pressable accessibilityRole="button" accessibilityLabel="Add expense" style={styles.fab} onPress={() => router.push('/add-expense')}>
        <Text style={{ color: colors.primaryText, fontSize: 34, lineHeight: 36 }}>+</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  big: { fontSize: 26, fontWeight: '700', color: colors.text },
  left: { fontSize: 16, color: colors.muted },
  catName: { fontSize: 17, fontWeight: '600', color: colors.text },
  catAmount: { fontSize: 15, color: colors.text },
  small: { fontSize: 13, color: colors.muted },
  links: { gap: space(2) },
  fab: {
    position: 'absolute', right: space(6), bottom: space(10), width: 64, height: 64, borderRadius: 32,
    backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000', shadowOpacity: 0.2, shadowRadius: 8, shadowOffset: { width: 0, height: 3 }, elevation: 4,
  },
});
