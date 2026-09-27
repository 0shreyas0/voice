import AsyncStorage from '@react-native-async-storage/async-storage';
import type { User } from './api/client';

const STORAGE_KEY = 'silentsignal.mobile.session';

export interface MobileSession {
  token: string;
  user: User;
}

export async function loadStoredSession(): Promise<MobileSession | null> {
  try {
    const raw = await AsyncStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as MobileSession;
    return parsed && typeof parsed.token === 'string' && parsed.user ? parsed : null;
  } catch {
    return null;
  }
}

export async function saveStoredSession(session: MobileSession): Promise<void> {
  try {
    await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(session));
  } catch {}
}

export async function clearStoredSession(): Promise<void> {
  try {
    await AsyncStorage.removeItem(STORAGE_KEY);
  } catch {}
}

const THEME_STORAGE_KEY = 'silentsignal.mobile.theme';

export type AppTheme = 'light' | 'dark';

export async function loadStoredTheme(): Promise<AppTheme> {
  try {
    const raw = await AsyncStorage.getItem(THEME_STORAGE_KEY);
    return raw === 'dark' ? 'dark' : 'light'; // Default is light
  } catch {
    return 'light'; // Default is light
  }
}

export async function saveStoredTheme(theme: AppTheme): Promise<void> {
  try {
    await AsyncStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch {}
}
