import { useMemo, useRef, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { createApiClient, type AuthResponse, type User } from './src/api/client';
import { AGENTS_URL, API_URL } from './src/config';
import { AuthScreen } from './src/screens/AuthScreen';
import { OnboardingChatScreen } from './src/screens/OnboardingChatScreen';
import { SessionScreen } from './src/screens/SessionScreen';
import { SetupFormScreen } from './src/screens/SetupFormScreen';

type Route = { name: 'auth' } | { name: 'chat' } | { name: 'form'; notice?: string } | { name: 'session' };

export default function App() {
  const tokenRef = useRef<string | null>(null); // in memory only: signing in again after a restart is intended
  const [user, setUser] = useState<User | null>(null);
  const [route, setRoute] = useState<Route>({ name: 'auth' });

  const api = useMemo(
    () =>
      createApiClient({
        apiUrl: API_URL,
        agentsUrl: AGENTS_URL,
        getToken: () => tokenRef.current,
        onUnauthorized: () => {
          tokenRef.current = null;
          setUser(null);
          setRoute({ name: 'auth' });
        },
      }),
    [],
  );

  async function onAuthed(res: AuthResponse) {
    tokenRef.current = res.access_token;
    setUser(res.user);
    try {
      const [config, contacts] = await Promise.all([api.getConfig(), api.listContacts()]);
      const ready = config.codeword_set && config.cancelword_set && contacts.length > 0;
      setRoute(ready ? { name: 'session' } : { name: 'chat' });
    } catch {
      setRoute({ name: 'chat' });
    }
  }

  function signOut() {
    tokenRef.current = null;
    setUser(null);
    setRoute({ name: 'auth' });
  }

  let screen;
  if (!user || route.name === 'auth') {
    screen = <AuthScreen api={api} onAuthed={onAuthed} />;
  } else if (route.name === 'chat') {
    screen = (
      <OnboardingChatScreen
        api={api}
        onDone={() => setRoute({ name: 'session' })}
        onUseForm={(notice) => setRoute({ name: 'form', notice })}
      />
    );
  } else if (route.name === 'form') {
    screen = (
      <SetupFormScreen
        api={api}
        notice={route.notice}
        onDone={() => setRoute({ name: 'session' })}
        onOpenChat={() => setRoute({ name: 'chat' })}
      />
    );
  } else {
    screen = <SessionScreen api={api} user={user} onEditSetup={() => setRoute({ name: 'form' })} onSignOut={signOut} />;
  }

  return (
    <>
      {screen}
      <StatusBar style="dark" />
    </>
  );
}
