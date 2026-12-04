import { useState } from 'react';
import { Alert, Modal, Pressable, Switch, Text, View } from 'react-native';
import type { BankLink } from '../api/bank';
import { TellerConnect, type ConnectMessage } from '../components/TellerConnect';
import { colors, space } from '../components/theme';
import { Button, Card, ErrorText, Muted, Screen } from '../components/ui';
import { useBankLinks, useDisconnectBank, useLinkBank, useSetAccountIncluded, useSyncNow } from '../hooks/useBank';
import { useHousehold } from '../hooks/useHousehold';
import { bankConfig } from '../lib/config';
import { timeAgo } from '../lib/timeAgo';

export default function BankAccountsScreen() {
  const cfg = bankConfig();
  const household = useHousehold();
  const h = household.data?.id ?? '';
  const links = useBankLinks(household.data?.id);
  const link = useLinkBank(h);
  const sync = useSyncNow(h);
  const disconnect = useDisconnectBank(h);
  const include = useSetAccountIncluded(h);
  // undefined = closed; {} = new connection; { enrollmentId } = repair an existing one
  const [connect, setConnect] = useState<{ enrollmentId?: string }>();
  const [failure, setFailure] = useState<string>();

  if (!cfg) return <Screen><Muted>Bank linking isn't set up yet.</Muted></Screen>;

  function onConnectMessage(m: ConnectMessage) {
    if (m.type === 'success') {
      link.mutate({ accessToken: m.accessToken, enrollmentId: m.enrollmentId, institutionName: m.institutionName });
    } else if (m.type === 'failure') {
      setFailure(m.message);
    }
    setConnect(undefined);
  }

  function confirmDisconnect(l: BankLink) {
    Alert.alert(`Disconnect ${l.institutionName}?`, 'Purchases already imported stay. New ones stop coming in.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Disconnect', style: 'destructive', onPress: () => disconnect.mutate(l.id) },
    ]);
  }

  return (
    <Screen>
      <Button title="Connect a bank" onPress={() => { setFailure(undefined); setConnect({}); }} loading={link.isPending} />
      {!!links.data?.length && (
        <Button title="Sync now" kind="secondary" onPress={() => sync.mutate(undefined)} loading={sync.isPending} />
      )}
      {failure && <ErrorText error={new Error(failure)} />}
      <ErrorText error={link.error ?? sync.error ?? disconnect.error ?? include.error ?? links.error} />
      {link.data && <Muted>Linked! {link.data.imported} purchase{link.data.imported === 1 ? '' : 's'} added to your inbox.</Muted>}

      {links.data?.length === 0 && <Muted>Link a bank and new purchases show up in your inbox to review.</Muted>}
      {links.data?.map((l) => (
        <Card key={l.id}>
          <Text style={{ fontSize: 18, fontWeight: '700', color: colors.text }}>{l.institutionName}</Text>
          {l.status === 'active' ? (
            <>
              <Muted>{l.ownerName}'s · {l.lastSyncedAt ? `Synced ${timeAgo(l.lastSyncedAt)}` : 'Not synced yet'}</Muted>
              {l.lastError && <Text style={{ color: colors.warning }}>{l.lastError}</Text>}
            </>
          ) : (
            <>
              <Text style={{ color: colors.danger, fontWeight: '600' }}>Needs reconnecting</Text>
              {l.lastError && <Muted>{l.lastError}</Muted>}
            </>
          )}
          {l.accounts.map((a) => (
            <View key={a.id} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ fontSize: 16, color: colors.text }}>{a.name} ••{a.lastFour}</Text>
              <Switch accessibilityLabel={`Include ${a.name}`} value={a.include}
                onValueChange={(v) => include.mutate({ accountId: a.id, include: v })} />
            </View>
          ))}
          <View style={{ flexDirection: 'row', gap: space(4) }}>
            {l.status === 'disconnected' && (
              <Pressable accessibilityRole="button" onPress={() => setConnect({ enrollmentId: l.enrollmentId })}>
                <Text style={{ color: colors.primary, fontSize: 16 }}>Reconnect</Text>
              </Pressable>
            )}
            <Pressable accessibilityRole="button" onPress={() => confirmDisconnect(l)}>
              <Text style={{ color: colors.danger, fontSize: 16 }}>Disconnect</Text>
            </Pressable>
          </View>
        </Card>
      ))}

      <Modal visible={!!connect} animationType="slide" onRequestClose={() => setConnect(undefined)}>
        <View style={{ flex: 1, paddingTop: space(12), backgroundColor: colors.bg }}>
          <Pressable accessibilityRole="button" onPress={() => setConnect(undefined)} style={{ padding: space(4) }}>
            <Text style={{ color: colors.primary, fontSize: 16 }}>Cancel</Text>
          </Pressable>
          {connect && (
            <TellerConnect applicationId={cfg.tellerApplicationId} environment={cfg.tellerEnv}
              enrollmentId={connect.enrollmentId} onMessage={onConnectMessage} />
          )}
        </View>
      </Modal>
    </Screen>
  );
}
