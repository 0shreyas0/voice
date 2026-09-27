import { useState } from 'react';
import { View } from 'react-native';
import { ApiError, type ApiClient, type AuthResponse } from '../api/client';
import { Button, Card, CardSection, Field, IconButton, Note, Row, Screen, Text, ThemeToggle } from '../components/ui';
import { ArrowLeft } from '../components/ui/icons';

export type AuthMode = 'login' | 'signup';

export function AuthScreen({
  api,
  initialMode = 'login',
  onAuthed,
  onBack,
}: {
  api: ApiClient;
  initialMode?: AuthMode;
  onAuthed: (res: AuthResponse) => void;
  onBack?: () => void;
}) {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit() {
    setBusy(true);
    setError('');
    try {
      const res = mode === 'login' ? await api.login(email.trim(), password) : await api.signup(email.trim(), password, name.trim());
      onAuthed(res);
    } catch (e) {
      setError(e instanceof ApiError ? e.detail : String(e));
    } finally {
      setBusy(false);
    }
  }

  const signup = mode === 'signup';

  return (
    <Screen maxWidth="max-w-[460px]">
      <Row className="justify-between items-center">
        {onBack ? <IconButton icon={ArrowLeft} label="Back" onPress={onBack} /> : <View />}
        <Row className="items-center gap-3">
          <Text variant="eyebrow">SilentSignal</Text>
          <ThemeToggle />
        </Row>
      </Row>

      <View className="gap-2 pt-2">
        <Text variant="h1">{signup ? 'Create your account' : 'Welcome back'}</Text>
        <Text variant="body">
          {signup ? 'Your circle and walk settings stay with your account.' : 'Log in to start a walk.'}
        </Text>
      </View>

      <Card>
        <CardSection className="gap-4 pb-3">
          {signup && (
            <Field label="Name" value={name} onChangeText={setName} autoCapitalize="words" autoComplete="name" />
          )}
          <Field
            label="Email"
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoComplete="email"
            textContentType="emailAddress"
          />
          <Field
            label="Password"
            hint={signup ? 'At least 8 characters' : undefined}
            value={password}
            onChangeText={setPassword}
            secureTextEntry
            autoComplete={signup ? 'new-password' : 'current-password'}
            onSubmitEditing={submit}
          />
          <Note tone="invalid">{error}</Note>
        </CardSection>
        <Button nested title={signup ? 'Create account' : 'Log in'} onPress={submit} busy={busy} />
      </Card>

      <Button
        variant="link"
        title={signup ? 'Have an account? Log in' : 'New here? Create an account'}
        onPress={() => {
          setMode(signup ? 'login' : 'signup');
          setError('');
        }}
      />
    </Screen>
  );
}
