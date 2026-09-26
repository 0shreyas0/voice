// EXPO_PUBLIC_* vars are inlined at bundle time by Expo; they must be read as literal
// `process.env.EXPO_PUBLIC_...` expressions (no destructuring).
export const API_URL = (process.env.EXPO_PUBLIC_API_URL || 'http://localhost:8000').replace(/\/+$/, '');
export const AGENTS_URL = (process.env.EXPO_PUBLIC_AGENTS_URL || 'http://localhost:8002').replace(/\/+$/, '');
