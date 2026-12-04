import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import type { InboxItem } from '../api/bank';
import { CategoryChips } from '../components/CategoryChips';
import { colors, space } from '../components/theme';
import { Card, ErrorText, Muted, Screen } from '../components/ui';
import { useAcceptImport, useInbox, useMatchImport, useSkipImport, useUnskipImport } from '../hooks/useBank';
import { useCategories } from '../hooks/useCategories';
import { useHousehold } from '../hooks/useHousehold';
import { formatCents } from '../lib/money';

const day = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

function Tab({ label, on, onPress }: { label: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="tab" accessibilityState={{ selected: on }} onPress={onPress}
      style={{ paddingVertical: space(2), paddingHorizontal: space(4), borderBottomWidth: 2, borderColor: on ? colors.primary : 'transparent' }}>
      <Text style={{ fontSize: 16, fontWeight: on ? '700' : '500', color: on ? colors.text : colors.muted }}>{label}</Text>
    </Pressable>
  );
}

function Link({ label, onPress, color = colors.primary }: { label: string; onPress: () => void; color?: string }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={8}>
      <Text style={{ color, fontSize: 16, fontWeight: '600' }}>{label}</Text>
    </Pressable>
  );
}

/** Shared household inbox: one tap on a category turns a bank purchase into an expense. */
export default function InboxScreen() {
  const household = useHousehold();
  const h = household.data?.id ?? '';
  const [tab, setTab] = useState<'new' | 'skipped'>('new');
  const list = useInbox(household.data?.id, tab);
  const cats = useCategories(household.data?.id);
  const accept = useAcceptImport(h);
  const match = useMatchImport(h);
  const skip = useSkipImport(h);
  const unskip = useUnskipImport(h);

  const row = (i: InboxItem) => (
    <Card key={i.id}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <Text style={{ fontSize: 17, fontWeight: '600', color: colors.text, flexShrink: 1 }}>{i.merchant ?? i.description}</Text>
        <Text style={{ fontSize: 17, fontWeight: '600', color: colors.text }}>{formatCents(i.amountCents)}</Text>
      </View>
      <Muted>{`${i.accountName} ••${i.lastFour} · ${i.ownerName} · ${day(i.postedOn)}`}</Muted>
      {tab === 'new' ? (
        <>
          {i.match && (
            <View style={{ gap: space(1) }}>
              <Text style={{ color: colors.warning }}>Looks like an expense already logged on {day(i.match.spentOn)}</Text>
              <Link label="Already logged" onPress={() => match.mutate({ id: i.id, expenseId: i.match!.expenseId })} />
            </View>
          )}
          <CategoryChips items={cats.data ?? []} selected={undefined} onSelect={(categoryId) => accept.mutate({ id: i.id, categoryId })} />
          <Link label="Skip" color={colors.muted} onPress={() => skip.mutate(i.id)} />
        </>
      ) : (
        <Link label="Undo" onPress={() => unskip.mutate(i.id)} />
      )}
    </Card>
  );

  return (
    <Screen>
      <View accessibilityRole="tablist" style={{ flexDirection: 'row' }}>
        <Tab label="To review" on={tab === 'new'} onPress={() => setTab('new')} />
        <Tab label="Skipped" on={tab === 'skipped'} onPress={() => setTab('skipped')} />
      </View>
      <ErrorText error={accept.error ?? match.error ?? skip.error ?? unskip.error ?? list.error} />
      {list.isPending && <ActivityIndicator />}
      {list.data?.length === 0 && <Muted>{tab === 'new' ? 'All caught up.' : 'Nothing skipped.'}</Muted>}
      {list.data?.map(row)}
    </Screen>
  );
}
