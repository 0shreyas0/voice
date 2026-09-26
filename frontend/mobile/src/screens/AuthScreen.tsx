import { useState } from 'react';
import { ApiError, type ApiClient, type AuthResponse } from '../api/client';
import { Button, Card, ErrorText, Field, Muted, Screen, Title } from '../ui';

export function AuthScreen({ api, onAuthed }: { api: ApiClient; onAuthed: (res: AuthResponse) => void }) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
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

  return (
    <Screen>
      <Title>SilentSignal</Title>
      <Muted>Quietly lets your trusted people know when something is wrong.</Muted>
      <Card>
        {mode === 'signup' && <Field label="Name" value={name} onChangeText={setName} autoCapitalize="words" />}
        <Field label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoComplete="email" />
        <Field
          label={mode === 'signup' ? 'Password (at least 8 characters)' : 'Password'}
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          onSubmitEditing={submit}
        />
        <ErrorText>{error}</ErrorText>
        <Button title={mode === 'login' ? 'Log in' : 'Create account'} onPress={submit} busy={busy} />
        <Button
          variant="link"
          title={mode === 'login' ? 'New here? Create an account' : 'Have an account? Log in'}
          onPress={() => {
            setMode(mode === 'login' ? 'signup' : 'login');
            setError('');
          }}
        />
      </Card>
    </Screen>
  );
}
