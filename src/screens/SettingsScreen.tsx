import { router } from 'expo-router';
import { Share, Text } from 'react-native';
import { colors } from '../components/theme';
import { Button, Card, ErrorText, Muted, Screen, Title } from '../components/ui';
import { formatInviteCode } from '../lib/invite';
import { useCreateInvite, useHousehold, useMembers } from '../hooks/useHousehold';
import { useSession, useSignOut } from '../hooks/useSession';
import { bankConfig } from '../lib/config';

export default function SettingsScreen() {
  const session = useSession();
  const household = useHousehold();
  const members = useMembers(household.data?.id);
  const invite = useCreateInvite();
  const signOut = useSignOut();

  const names = (members.data ?? [])
    .map((m) => (m.userId === session.data?.id ? `${m.displayName} (you)` : m.displayName)).join(', ');

  async function onInvite() {
    try {
      const code = await invite.mutateAsync();
      await Share.share({ message: `Join our budget with code ${formatInviteCode(code)}` });
    } catch {
      // shown through invite.error
    }
  }

  return (
    <Screen>
      <Card>
        <Muted>Household</Muted>
        <Title>{household.data?.name ?? ''}</Title>
        {!!names && <Text style={{ fontSize: 16, color: colors.text }}>{names}</Text>}
      </Card>
      <Card>
        <Muted>Invite your partner with a code. It works once, for 7 days, and making a new one cancels the old one.</Muted>
        {invite.data && (
          <Text selectable adjustsFontSizeToFit numberOfLines={1} style={{ fontSize: 30, fontWeight: '700', letterSpacing: 3, textAlign: 'center', color: colors.text }}>{formatInviteCode(invite.data)}</Text>
        )}
        <Button title="Invite partner" kind="secondary" onPress={onInvite} loading={invite.isPending} />
      </Card>
      {bankConfig() && (
        <Card>
          <Muted>Link your banks and new purchases land in an inbox for you to sort.</Muted>
          <Button title="Bank accounts" kind="secondary" onPress={() => router.push('/bank')} />
        </Card>
      )}
      <ErrorText error={invite.error ?? signOut.error} />
      <Button title="Sign out" kind="danger" onPress={() => signOut.mutate([])} loading={signOut.isPending} />
      <Muted>Signed in as {session.data?.email ?? ''}</Muted>
    </Screen>
  );
}
