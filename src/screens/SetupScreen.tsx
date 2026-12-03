import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Share, Text } from 'react-native';
import { Button, Card, ErrorText, Field, Muted, Screen, Title } from '../components/ui';
import { colors } from '../components/theme';
import { useCreateHousehold, useCreateInvite, useJoinHousehold } from '../hooks/useHousehold';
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
    await create.mutateAsync({ name, displayName });
    setInvite(await createInvite.mutateAsync());
    setMode('invite');
  }

  if (mode === 'invite') {
    return (
      <Screen>
        <Title>Invite your partner</Title>
        <Muted>They sign up, choose “Join my partner”, and enter this code. It works for 7 days.</Muted>
        <Card><Text selectable style={{ fontSize: 40, fontWeight: '700', letterSpacing: 6, textAlign: 'center', color: colors.text }}>{invite}</Text></Card>
        <Button title="Share code" kind="secondary" onPress={() => Share.share({ message: `Join our budget with code ${invite}` })} />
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
        <Muted>Ask your partner for the 6-character code from their Settings.</Muted>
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
