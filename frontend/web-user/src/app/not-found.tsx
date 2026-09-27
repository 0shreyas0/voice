import { redirect } from 'next/navigation';

// Unknown URLs go back to the dashboard (or to sign-in when signed out).
export default function NotFound() {
  redirect('/');
}
