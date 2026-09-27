// EXPO_PUBLIC_* vars are inlined at bundle time by Expo; they must be read as literal
// `process.env.EXPO_PUBLIC_...` expressions (no destructuring).
function resolveApiUrl(): string {
  if (typeof window !== 'undefined' && (window.location?.hostname === 'localhost' || window.location?.hostname === '127.0.0.1')) {
    return 'http://localhost:8000';
  }
  return (process.env.EXPO_PUBLIC_API_URL || 'http://localhost:8000').replace(/\/+$/, '');
}

function resolveAgentsUrl(): string {
  if (typeof window !== 'undefined' && (window.location?.hostname === 'localhost' || window.location?.hostname === '127.0.0.1')) {
    return 'http://localhost:8002';
  }
  return (process.env.EXPO_PUBLIC_AGENTS_URL || 'http://localhost:8002').replace(/\/+$/, '');
}

export const API_URL = resolveApiUrl();
export const AGENTS_URL = resolveAgentsUrl();
