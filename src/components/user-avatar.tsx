'use client';

import useSWR from 'swr';
import type { Person } from '@/lib/types';

/**
 * The signed-in person's face. The picture is the one set on their own "Me" entry in People,
 * so changing it there changes it here and in the top bar; with none, their initial.
 */
export function useSelfImage(): string | null {
  const { data } = useSWR<{ items: Person[] }>('/api/people');
  return data?.items.find((p) => p.isSelf)?.image ?? null;
}

/** Who is signed in. From the API, so the pages themselves stay static; cached, so it is there at once. */
export function useCurrentUser(): { name: string; email: string } {
  const { data } = useSWR<{ user: { name: string; email: string } }>('/api/auth/me');
  return { name: data?.user.name ?? '', email: data?.user.email ?? '' };
}

export function UserAvatar({ name, size = 36, className = '' }: { name: string; size?: number; className?: string }) {
  const image = useSelfImage();
  const initial = name.trim().slice(0, 1).toUpperCase() || '·';
  return (
    <span
      className={`rounded-full overflow-hidden flex items-center justify-center font-bold shrink-0 ${className}`}
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.38),
        background: image ? 'var(--surface-2)' : 'var(--brass)',
        color: 'var(--on-brass)',
      }}
      title={name}
    >
      {image ? (
        // eslint-disable-next-line @next/next/no-img-element -- an uploaded data URL, already sized
        <img src={image} alt={name} className="w-full h-full object-cover" />
      ) : (
        initial
      )}
    </span>
  );
}
