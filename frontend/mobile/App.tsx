import './src/global.css';
import { useCallback, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { DMSans_400Regular } from '@expo-google-fonts/dm-sans/400Regular';
import { DMSans_500Medium } from '@expo-google-fonts/dm-sans/500Medium';
import { DMSans_600SemiBold } from '@expo-google-fonts/dm-sans/600SemiBold';
import { DMSans_700Bold } from '@expo-google-fonts/dm-sans/700Bold';
import { DMMono_400Regular } from '@expo-google-fonts/dm-mono/400Regular';
import { DMMono_500Medium } from '@expo-google-fonts/dm-mono/500Medium';
import { HeroUINativeProvider, type HeroUINativeConfig } from 'heroui-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { createApiClient, type AuthResponse, type User } from './src/api/client';
import { AGENTS_URL, API_URL } from './src/config';
import { AuthScreen, type AuthMode } from './src/screens/AuthScreen';
import { IntroScreen } from './src/screens/IntroScreen';
import { SessionScreen } from './src/screens/SessionScreen';
import { SetupFormScreen } from './src/screens/SetupFormScreen';

// Hold the splash until DM Sans / DM Mono are ready, so no system font ever flashes.
SplashScreen.preventAutoHideAsync().catch(() => {});

const HERO_CONFIG: HeroUINativeConfig = { devInfo: { stylingPrinciples: false }, toast: false };

type Route =
  | { name: 'intro' }
  | { name: 'auth'; mode: AuthMode }
  | { name: 'form'; notice?: string }
  | { name: 'session' };

export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    DMSans_400Regular,
    DMSans_500Medium,
    DMSans_600SemiBold,
    DMSans_700Bold,
    DMMono_400Regular,
    DMMono_500Medium,
  });

  const tokenRef = useRef<string | null>(null); // in memory only: signing in again after a restart is intended
  const [user, setUser] = useState<User | null>(null);
  const [route, setRoute] = useState<Route>({ name: 'intro' });

  const api = useMemo(
    () =>
      createApiClient({
        apiUrl: API_URL,
        agentsUrl: AGENTS_URL,
        getToken: () => tokenRef.current,
        onUnauthorized: () => {
          tokenRef.current = null;
          setUser(null);
          setRoute({ name: 'auth', mode: 'login' });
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
      setRoute(ready ? { name: 'session' } : { name: 'form' });
    } catch {
      setRoute({ name: 'form' });
    }
  }

  function signOut() {
    tokenRef.current = null;
    setUser(null);
    setRoute({ name: 'auth', mode: 'login' });
  }

  const onRootLayout = useCallback(() => {
    if (fontsLoaded || fontError) SplashScreen.hideAsync().catch(() => {});
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) return null;

  let screen;
  if (route.name === 'intro') {
    screen = (
      <IntroScreen
        onCreateAccount={() => setRoute({ name: 'auth', mode: 'signup' })}
        onLogIn={() => setRoute({ name: 'auth', mode: 'login' })}
      />
    );
  } else if (!user || route.name === 'auth') {
    screen = (
      <AuthScreen
        api={api}
        initialMode={route.name === 'auth' ? route.mode : 'login'}
        onAuthed={onAuthed}
        onBack={() => setRoute({ name: 'intro' })}
      />
    );
  } else if (route.name === 'form') {
    screen = <SetupFormScreen api={api} notice={route.notice} onDone={() => setRoute({ name: 'session' })} />;
  } else {
    screen = <SessionScreen api={api} user={user} onEditSetup={() => setRoute({ name: 'form' })} onSignOut={signOut} />;
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <HeroUINativeProvider config={HERO_CONFIG}>
          <View style={{ flex: 1 }} onLayout={onRootLayout}>
            {screen}
          </View>
          <StatusBar style="auto" />
        </HeroUINativeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
