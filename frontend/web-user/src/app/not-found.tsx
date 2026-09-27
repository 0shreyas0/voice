import { redirect } from 'next/navigation';

// Unknown URLs go back to alert history.
export default function NotFound() {
  redirect('/');
}
