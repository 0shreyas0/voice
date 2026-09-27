import './src/global.css';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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

import { clearStoredSession, loadStoredSession, saveStoredSession } from './src/storage';
import { ThemeProvider, useAppTheme } from './src/context/ThemeContext';

// Hold the splash until DM Sans / DM Mono are ready, auth session is restored, and theme is loaded.
SplashScreen.preventAutoHideAsync().catch(() => {});

const HERO_CONFIG: HeroUINativeConfig = { devInfo: { stylingPrinciples: false }, toast: false };

type Route =
  | { name: 'intro' }
  | { name: 'auth'; mode: AuthMode }
  | { name: 'form'; notice?: string }
  | { name: 'session' };

function AppContent({
  fontsLoaded,
  fontError,
  themeRestored,
}: {
  fontsLoaded: boolean;
  fontError: Error | null;
  themeRestored: boolean;
}) {
  const { isDark } = useAppTheme();
  const tokenRef = useRef<string | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [route, setRoute] = useState<Route>({ name: 'intro' });
  const [authRestored, setAuthRestored] = useState(false);

  const api = useMemo(
    () =>
      createApiClient({
        apiUrl: API_URL,
        agentsUrl: AGENTS_URL,
        getToken: () => tokenRef.current,
        onUnauthorized: () => {
          tokenRef.current = null;
          setUser(null);
          clearStoredSession().catch(() => {});
          setRoute({ name: 'auth', mode: 'login' });
        },
      }),
    [],
  );

  useEffect(() => {
    let cancelled = false;
    loadStoredSession()
      .then(async (saved) => {
        if (cancelled) return;
        if (saved) {
          tokenRef.current = saved.token;
          setUser(saved.user);
          try {
            const [config, contacts] = await Promise.all([api.getConfig(), api.listContacts()]);
            const ready = config.codeword_set && config.cancelword_set && contacts.length > 0;
            if (!cancelled) setRoute(ready ? { name: 'session' } : { name: 'form' });
          } catch {
            if (!cancelled) setRoute({ name: 'session' });
          }
        }
      })
      .finally(() => {
        if (!cancelled) setAuthRestored(true);
      });
    return () => {
      cancelled = true;
    };
  }, [api]);

  async function onAuthed(res: AuthResponse) {
    tokenRef.current = res.access_token;
    setUser(res.user);
    await saveStoredSession({ token: res.access_token, user: res.user });
    try {
      const [config, contacts] = await Promise.all([api.getConfig(), api.listContacts()]);
      const ready = config.codeword_set && config.cancelword_set && contacts.length > 0;
      setRoute(ready ? { name: 'session' } : { name: 'form' });
    } catch {
      setRoute({ name: 'form' });
    }
  }

  async function signOut() {
    tokenRef.current = null;
    setUser(null);
    await clearStoredSession();
    setRoute({ name: 'auth', mode: 'login' });
  }

  const onRootLayout = useCallback(() => {
    if ((fontsLoaded || fontError) && authRestored && themeRestored) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [fontsLoaded, fontError, authRestored, themeRestored]);

  if ((!fontsLoaded && !fontError) || !authRestored || !themeRestored) return null;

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
    <View style={{ flex: 1 }} onLayout={onRootLayout}>
      {screen}
      <StatusBar style={isDark ? 'light' : 'dark'} />
    </View>
  );
}

export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    DMSans_400Regular,
    DMSans_500Medium,
    DMSans_600SemiBold,
    DMSans_700Bold,
    DMMono_400Regular,
    DMMono_500Medium,
  });

  const [themeRestored, setThemeRestored] = useState(false);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <ThemeProvider onRestored={() => setThemeRestored(true)}>
          <HeroUINativeProvider config={HERO_CONFIG}>
            <AppContent
              fontsLoaded={fontsLoaded}
              fontError={fontError}
              themeRestored={themeRestored}
            />
          </HeroUINativeProvider>
        </ThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
