import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert } from 'react-native';
import { CategoryChips } from '../components/CategoryChips';
import { Button, ErrorText, Field, Screen } from '../components/ui';
import { useCategories } from '../hooks/useCategories';
import { useDeleteExpense, useExpense, useUpdateExpense } from '../hooks/useExpenses';
import { useHousehold } from '../hooks/useHousehold';
import { formatCents, parseCents } from '../lib/money';
import { isValidDate } from '../lib/validate';

export default function EditExpenseScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const household = useHousehold();
  const hid = household.data?.id ?? '';
  const expense = useExpense(id);
  const categories = useCategories(household.data?.id);
  const update = useUpdateExpense(hid);
  const remove = useDeleteExpense(hid);

  const [amount, setAmount] = useState('');
  const [categoryId, setCategoryId] = useState<string>();
  const [date, setDate] = useState('');
  const [note, setNote] = useState('');

  useEffect(() => {
    const e = expense.data;
    if (!e) return;
    setAmount(formatCents(e.amountCents).replace(/[$,]/g, ''));
    setCategoryId(e.categoryId);
    setDate(e.spentOn);
    setNote(e.note ?? '');
  }, [expense.data]);

  if (expense.isPending) return <Screen><ActivityIndicator /></Screen>;
  if (expense.error) return <Screen><ErrorText error={expense.error} /></Screen>;

  const parsed = parseCents(amount);
  const dateOk = isValidDate(date);

  function save() {
    if (!parsed.ok || !categoryId) return;
    update.mutate({ id, patch: { amountCents: parsed.cents, categoryId, spentOn: date, note: note.trim() || null } },
      { onSuccess: () => router.back() });
  }

  function confirmDelete() {
    Alert.alert('Delete this expense?', "This can't be undone.", [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => remove.mutate(id, { onSuccess: () => router.back() }) },
    ]);
  }

  return (
    <Screen>
      <Field label="Amount" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
      {amount !== '' && !parsed.ok && <ErrorText error={new Error(parsed.error)} />}
      <CategoryChips items={categories.data ?? []} selected={categoryId} onSelect={setCategoryId} />
      <Field label="Date" value={date} onChangeText={setDate} placeholder="YYYY-MM-DD" />
      {!dateOk && <ErrorText error={new Error('Use a date like 2026-12-31.')} />}
      <Field label="Note" value={note} onChangeText={setNote} placeholder="Optional" />
      <ErrorText error={update.error ?? remove.error} />
      <Button title="Save changes" onPress={save} disabled={!parsed.ok || !categoryId || !dateOk || !hid} loading={update.isPending} />
      <Button title="Delete expense" kind="danger" onPress={confirmDelete} loading={remove.isPending} />
    </Screen>
  );
}
