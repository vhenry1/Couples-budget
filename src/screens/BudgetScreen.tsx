import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, Text, View } from 'react-native';
import { colors, space } from '../components/theme';
import { Button, Card, ErrorText, Field, Muted, Screen } from '../components/ui';
import { useArchiveCategory, useCategories, useCreateCategory, useRenameCategory } from '../hooks/useCategories';
import { useHousehold } from '../hooks/useHousehold';
import { useMonth, useSaveMonthBudget } from '../hooks/useMonth';
import { useSelectedMonth } from '../hooks/useSelectedMonth';
import { monthLabel } from '../lib/dates';
import { formatCents, parseBudgetCents } from '../lib/money';

const PALETTE = ['#7BC47F', '#6C9BD2', '#E0A458', '#E57AA8', '#A99CD9', '#5FB8B3', '#D9785F', '#B5A642'];
const toInput = (cents: number) => (cents === 0 ? '' : formatCents(cents).replace(/[$,]/g, '').replace(/\.00$/, ''));

export default function BudgetScreen() {
  const household = useHousehold();
  const hid = household.data?.id ?? '';
  const [month] = useSelectedMonth();
  const summary = useMonth(household.data?.id, month);
  const categories = useCategories(household.data?.id);
  const save = useSaveMonthBudget(hid, month);
  const create = useCreateCategory(hid);
  const rename = useRenameCategory(hid);
  const archive = useArchiveCategory(hid);

  const [total, setTotal] = useState('');
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState(false);
  const [names, setNames] = useState<Record<string, string>>({});
  const [newName, setNewName] = useState('');

  // Fill the form from the server once per month; later refreshes only add rows for new categories,
  // so nothing typed is overwritten.
  const seeded = useRef<string | null>(null);
  useEffect(() => {
    const s = summary.data;
    if (!s) return;
    const key = `${month}:${s.budgetId}`;
    if (seeded.current !== key) {
      seeded.current = key;
      setTotal(toInput(s.totalCents));
      setAmounts(Object.fromEntries(s.lines.map((l) => [l.categoryId, toInput(l.budgetedCents)])));
    } else {
      setAmounts((prev) => ({ ...Object.fromEntries(s.lines.map((l) => [l.categoryId, toInput(l.budgetedCents)])), ...prev }));
    }
  }, [summary.data, month]);

  if (summary.isPending || categories.isPending) return <Screen><ActivityIndicator /></Screen>;

  const cats = categories.data ?? [];
  const totalParsed = parseBudgetCents(total);
  const parsed = cats.map((c) => [c.id, parseBudgetCents(amounts[c.id] ?? '')] as const);
  const allOk = totalParsed.ok && parsed.every(([, p]) => p.ok);
  const totalCents = totalParsed.ok ? totalParsed.cents : 0;
  const assigned = parsed.reduce((sum, [, p]) => sum + (p.ok ? p.cents : 0), 0);

  function onSave() {
    if (!allOk) return;
    save.mutate({
      totalCents, amounts: Object.fromEntries(parsed.map(([id, p]) => [id, p.ok ? p.cents : 0])),
    }, { onSuccess: () => router.back() });
  }

  function confirmArchive(id: string, name: string) {
    Alert.alert(`Archive ${name}?`, 'Past expenses keep this category. It leaves your budget and stops carrying money over.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Archive', style: 'destructive', onPress: () => archive.mutate(id) },
    ]);
  }

  return (
    <Screen>
      <Muted>{monthLabel(month)}</Muted>
      <Field label="Monthly total" value={total} onChangeText={setTotal} keyboardType="decimal-pad" placeholder="0" />
      {!totalParsed.ok && <ErrorText error={new Error(totalParsed.error)} />}

      <Card>
        {cats.map((c) => {
          const p = parseBudgetCents(amounts[c.id] ?? '');
          return (
            <View key={c.id} style={{ gap: space(1.5) }}>
              {editing ? (
                <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space(2) }}>
                  <View style={{ flex: 1 }}>
                    <Field label={`${c.name} name`} value={names[c.id] ?? c.name}
                      onChangeText={(v) => setNames((n) => ({ ...n, [c.id]: v }))}
                      onEndEditing={() => {
                        const next = (names[c.id] ?? c.name).trim();
                        if (next && next !== c.name) rename.mutate({ id: c.id, name: next });
                      }} />
                  </View>
                  <Pressable accessibilityRole="button" accessibilityLabel={`Archive ${c.name}`} onPress={() => confirmArchive(c.id, c.name)} hitSlop={8}>
                    <Text style={{ color: colors.danger, paddingBottom: space(3) }}>Archive</Text>
                  </Pressable>
                </View>
              ) : (
                <Field label={`${c.name} amount`} value={amounts[c.id] ?? ''} keyboardType="decimal-pad" placeholder="0"
                  onChangeText={(v) => setAmounts((a) => ({ ...a, [c.id]: v }))} />
              )}
              {!p.ok && <ErrorText error={new Error(p.error)} />}
            </View>
          );
        })}
        {assigned < totalCents && <Muted>Unassigned {formatCents(totalCents - assigned)}</Muted>}
        {assigned > totalCents && (
          <Text style={{ color: colors.warning }}>Categories add up to {formatCents(assigned - totalCents)} more than the total.</Text>
        )}
      </Card>

      <Button title={editing ? 'Done editing' : 'Edit categories'} kind="secondary" onPress={() => setEditing((e) => !e)} />
      {editing && (
        <Card>
          <Field label="New category" value={newName} onChangeText={setNewName} placeholder="e.g. Pets" />
          <Button title="Add category" kind="secondary" disabled={!newName.trim()} loading={create.isPending}
            onPress={() => create.mutate({ name: newName.trim(), color: PALETTE[cats.length % PALETTE.length] }, { onSuccess: () => setNewName('') })} />
        </Card>
      )}
      <ErrorText error={save.error ?? create.error ?? rename.error ?? archive.error ?? summary.error} />
      <Button title="Save budget" onPress={onSave} disabled={!allOk || !hid} loading={save.isPending} />
    </Screen>
  );
}
