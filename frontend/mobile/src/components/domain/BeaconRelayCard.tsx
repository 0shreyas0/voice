import { useEffect, useState } from 'react';
import type { ApiClient } from '../../api/client';
import { requestBeaconPermissions } from '../../beacon/permissions';
import { getBeaconLink } from '../../beacon/runtime';
import { Button, Card, CardSection, Note, Text } from '../ui';

export function BeaconRelayCard({ api, userId }: { api: ApiClient; userId: string | null }) {
  const link = getBeaconLink(api, () => userId);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    link?.relayModeOn().then(setOn).catch(() => {});
  }, [link]);

  async function toggle() {
    if (!link) return;
    setError('');
    setBusy(true);
    try {
      if (!on) {
        const permission = await requestBeaconPermissions();
        if (!permission.granted) {
          setError('Bluetooth permission is needed to relay. You can allow it in Android settings.');
          return;
        }
      }
      await link.setRelayMode(!on);
      setOn(!on);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not change relay mode.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardSection className="gap-3">
        <Text variant="h3">Beacon Link relay</Text>
        <Text variant="small">
          Help people nearby who have no signal. Your phone passes on encrypted SOS signals it cannot read. Uses some battery while on.
        </Text>
        {link ? (
          <Button
            title={on ? 'Relay mode on. Tap to turn off' : 'Turn on relay mode'}
            variant={on ? 'secondary' : 'primary'}
            busy={busy}
            onPress={toggle}
          />
        ) : (
          <Note>Beacon Link relay needs the Android app build. It is not available here.</Note>
        )}
        <Note tone="invalid">{error}</Note>
      </CardSection>
    </Card>
  );
}
