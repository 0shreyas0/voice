import { redirect } from 'next/navigation';

// Unknown URLs go back to the dashboard.
export default function NotFound() {
  redirect('/');
}
