import { router } from 'expo-router';
import { useState } from 'react';
import { Pressable, Text } from 'react-native';
import { AmountKeypad } from '../components/AmountKeypad';
import { CategoryChips } from '../components/CategoryChips';
import { colors } from '../components/theme';
import { Button, ErrorText, Field, Screen } from '../components/ui';
import { useCategories } from '../hooks/useCategories';
import { useAddExpense } from '../hooks/useExpenses';
import { useHousehold } from '../hooks/useHousehold';
import { toLocalDate } from '../lib/dates';
import { parseCents } from '../lib/money';
import { isValidDate } from '../lib/validate';

/** Fast path: keypad → category chip → Save. Date and note are tucked under More. */
export default function AddExpenseScreen() {
  const household = useHousehold();
  const hid = household.data?.id ?? '';
  const categories = useCategories(household.data?.id);
  const add = useAddExpense(hid);
  const [amount, setAmount] = useState('');
  const [categoryId, setCategoryId] = useState<string>();
  const [more, setMore] = useState(false);
  const [date, setDate] = useState(toLocalDate(new Date()));
  const [note, setNote] = useState('');

  const parsed = parseCents(amount);
  const dateOk = !more || isValidDate(date);
  const canSave = !!hid && parsed.ok && !!categoryId && dateOk;

  async function save() {
    if (!parsed.ok || !categoryId) return;
    await add.mutateAsync({
      categoryId, amountCents: parsed.cents,
      spentOn: more ? date : undefined, note: more && note.trim() ? note.trim() : undefined,
    });
    router.back();
  }

  return (
    <Screen>
      <Text accessibilityLabel="Amount" style={{ fontSize: 48, fontWeight: '700', textAlign: 'center', color: amount ? colors.text : colors.muted }}>
        ${amount || '0'}
      </Text>
      {amount !== '' && !parsed.ok && <ErrorText error={new Error(parsed.error)} />}
      <AmountKeypad value={amount} onChange={setAmount} />
      <CategoryChips items={categories.data ?? []} selected={categoryId} onSelect={setCategoryId} />
      <Pressable accessibilityRole="button" onPress={() => setMore((m) => !m)}>
        <Text style={{ color: colors.primary, fontSize: 16 }}>{more ? 'Less' : 'More'}</Text>
      </Pressable>
      {more && (
        <>
          <Field label="Date" value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" keyboardType="numbers-and-punctuation" />
          {!dateOk && <ErrorText error={new Error('Use a date like 2026-12-31.')} />}
          <Field label="Note" value={note} onChangeText={setNote} placeholder="Optional" />
        </>
      )}
      <ErrorText error={add.error} />
      <Button title="Save" onPress={save} disabled={!canSave} loading={add.isPending} />
    </Screen>
  );
}
