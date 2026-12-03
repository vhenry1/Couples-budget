import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Share, Text } from 'react-native';
import { Button, Card, ErrorText, Field, Muted, Screen, Title } from '../components/ui';
import { colors } from '../components/theme';
import { formatInviteCode } from '../lib/invite';
import { useCreateHousehold, useCreateInvite, useJoinHousehold } from '../hooks/useHousehold';
import { AppError } from '../lib/errors';
import { useSession } from '../hooks/useSession';

type Mode = 'choose' | 'create' | 'join' | 'invite';

export default function SetupScreen() {
  const qc = useQueryClient();
  const session = useSession();
  const displayName = session.data?.name ?? '';
  const [mode, setMode] = useState<Mode>('choose');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [invite, setInvite] = useState('');
  const create = useCreateHousehold();
  const createInvite = useCreateInvite();
  const join = useJoinHousehold();

  // Once a household exists the router moves on, so only refresh it after the code has been shown.
  const enterApp = () => qc.invalidateQueries({ queryKey: ['household'] });

  async function onCreate() {
    try {
      await create.mutateAsync({ name, displayName });
      setInvite(await createInvite.mutateAsync());
      setMode('invite');
    } catch (e) {
      // A retry after a dropped connection: the household exists, so just go in.
      if (e instanceof AppError && e.code === 'already_in_household') enterApp();
    }
  }

  if (mode === 'invite') {
    return (
      <Screen>
        <Title>Invite your partner</Title>
        <Muted>They sign up, choose “Join my partner”, and enter this code. It works for 7 days.</Muted>
        <Card><Text selectable adjustsFontSizeToFit numberOfLines={1} style={{ fontSize: 34, fontWeight: '700', letterSpacing: 3, textAlign: 'center', color: colors.text }}>{formatInviteCode(invite)}</Text></Card>
        <Button title="Share code" kind="secondary" onPress={() => Share.share({ message: `Join our budget with code ${formatInviteCode(invite)}` })} />
        <Button title="Continue" onPress={enterApp} />
      </Screen>
    );
  }

  if (mode === 'create') {
    return (
      <Screen>
        <Title>Start our budget</Title>
        <Field label="Household name" value={name} onChangeText={setName} placeholder="Our place" autoFocus />
        <ErrorText error={create.error ?? createInvite.error} />
        <Button title="Create" onPress={onCreate} disabled={!name.trim() || !session.data} loading={create.isPending || createInvite.isPending} />
        <Button title="Back" kind="secondary" onPress={() => setMode('choose')} />
      </Screen>
    );
  }

  if (mode === 'join') {
    return (
      <Screen>
        <Title>Join my partner</Title>
        <Muted>Ask your partner for the code from their Settings.</Muted>
        <Field label="Invite code" value={code} onChangeText={setCode} autoCapitalize="characters" autoCorrect={false} autoFocus />
        <ErrorText error={join.error} />
        <Button title="Join" onPress={() => join.mutate({ code, displayName })} disabled={!code.trim() || !session.data} loading={join.isPending} />
        <Button title="Back" kind="secondary" onPress={() => setMode('choose')} />
      </Screen>
    );
  }

  return (
    <Screen>
      <Title>Welcome{displayName ? `, ${displayName}` : ''}!</Title>
      <Muted>Set up a shared budget, or join the one your partner made.</Muted>
      <Button title="Start our budget" onPress={() => setMode('create')} />
      <Button title="Join my partner" kind="secondary" onPress={() => setMode('join')} />
    </Screen>
  );
}
