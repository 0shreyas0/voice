import './src/global.css';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import { DMSans_400Regular } from '@expo-google-fonts/dm-sans/400Regular';
import { DMSans_500Medium } from '@expo-google-fonts/dm-sans/500Medium';
import { DMSans_600SemiBold } from '@expo-google-fonts/dm-sans/600SemiBold';
import { DMSans_700Bold } from '@expo-google-fonts/dm-sans/700Bold';
import { BebasNeue_400Regular } from '@expo-google-fonts/bebas-neue/400Regular';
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
import { AlertHistoryScreen } from './src/screens/AlertHistoryScreen';
import { CodewordScreen } from './src/screens/CodewordScreen';
import { ContactsScreen } from './src/screens/ContactsScreen';
import { TabShell, type AppTab } from './src/TabShell';
import { installBeaconPrng } from './src/beacon/prng';
import { getBeaconLink } from './src/beacon/runtime';

// Hold the splash until DM Sans / DM Mono are ready, auth session is restored, and theme is loaded.
SplashScreen.preventAutoHideAsync().catch(() => {});
installBeaconPrng();

const HERO_CONFIG: HeroUINativeConfig = { devInfo: { stylingPrinciples: false }, toast: false };

type Route =
  | { name: 'intro' }
  | { name: 'auth'; mode: AuthMode }
  | { name: 'app' };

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
  const [activeTab, setActiveTab] = useState<AppTab>('guard');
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
          if (!cancelled) setRoute({ name: 'app' });
        }
      })
      .finally(() => {
        if (!cancelled) setAuthRestored(true);
      });
    return () => {
      cancelled = true;
    };
  }, [api]);

  useEffect(() => {
    if (!user) return;
    const userId = user.id;
    getBeaconLink(api, () => userId)?.prepare().catch(() => {});
  }, [api, user]);

  async function onAuthed(res: AuthResponse) {
    tokenRef.current = res.access_token;
    setUser(res.user);
    await saveStoredSession({ token: res.access_token, user: res.user });
    setRoute({ name: 'app' });
    setActiveTab('guard');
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
  } else if (route.name === 'app' && user) {
    let tabContent: React.ReactNode;
    if (activeTab === 'guard') {
      tabContent = (
        <SessionScreen
          api={api}
          user={user}
          onEditSetup={() => setActiveTab('codeword')}
          onSignOut={signOut}
        />
      );
    } else if (activeTab === 'codeword') {
      tabContent = <CodewordScreen api={api} user={user} />;
    } else if (activeTab === 'circle') {
      tabContent = <ContactsScreen api={api} />;
    } else if (activeTab === 'history') {
      tabContent = <AlertHistoryScreen api={api} />;
    } else {
      // setup tab
      tabContent = (
        <SetupFormScreen
          api={api}
          userId={user.id}
          onDone={() => setActiveTab('guard')}
        />
      );
    }
    screen = (
      <TabShell active={activeTab} onTabChange={setActiveTab}>
        {tabContent}
      </TabShell>
    );
  } else {
    // legacy fallback (should not reach)
    screen = (
      <SessionScreen
        api={api}
        user={user!}
        onEditSetup={() => setActiveTab('setup')}
        onSignOut={signOut}
      />
    );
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
    BebasNeue_400Regular,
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
