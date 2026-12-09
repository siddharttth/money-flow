import { redirect } from 'next/navigation';

/** The lifetime view now lives on Home. Old links and bookmarks land there. */
export default function LifetimeRedirect() {
  redirect('/dashboard');
}
