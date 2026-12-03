import { Share, Text } from 'react-native';
import { colors } from '../components/theme';
import { Button, Card, ErrorText, Muted, Screen, Title } from '../components/ui';
import { useCreateInvite, useHousehold, useMembers } from '../hooks/useHousehold';
import { useSession, useSignOut } from '../hooks/useSession';

export default function SettingsScreen() {
  const session = useSession();
  const household = useHousehold();
  const members = useMembers(household.data?.id);
  const invite = useCreateInvite();
  const signOut = useSignOut();

  const names = (members.data ?? [])
    .map((m) => (m.userId === session.data?.id ? `${m.displayName} (you)` : m.displayName)).join(', ');

  async function onInvite() {
    const code = await invite.mutateAsync();
    await Share.share({ message: `Join our budget with code ${code}` });
  }

  return (
    <Screen>
      <Card>
        <Muted>Household</Muted>
        <Title>{household.data?.name ?? ''}</Title>
        {!!names && <Text style={{ fontSize: 16, color: colors.text }}>{names}</Text>}
      </Card>
      <Card>
        <Muted>Invite your partner with a code. Codes work once and last 7 days.</Muted>
        {invite.data && (
          <Text selectable style={{ fontSize: 34, fontWeight: '700', letterSpacing: 6, textAlign: 'center', color: colors.text }}>{invite.data}</Text>
        )}
        <Button title="Invite partner" kind="secondary" onPress={onInvite} loading={invite.isPending} />
      </Card>
      <ErrorText error={invite.error ?? signOut.error} />
      <Button title="Sign out" kind="danger" onPress={() => signOut.mutate([])} loading={signOut.isPending} />
      <Muted>Signed in as {session.data?.email ?? ''}</Muted>
    </Screen>
  );
}
