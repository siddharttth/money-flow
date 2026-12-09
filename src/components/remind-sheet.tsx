'use client';

import { useEffect, useState } from 'react';
import { dayLabel, todayISO } from '@/lib/dates';
import { formatINR } from '@/lib/money';
import { ageLabel, daysSince, remindMessage, type RemindTone } from '@/lib/people-view';
import { Modal } from './ui';
import { PersonMark } from './icons';

export type RemindTarget = {
  id: string;
  name: string;
  color: string;
  image?: string | null;
  amountMinor: number;
  openSince: string | null;
};

const TONES: { key: RemindTone; label: string }[] = [
  { key: 'friendly', label: 'Friendly' },
  { key: 'direct', label: 'Direct' },
  { key: 'playful', label: 'Playful' },
];

/* When each person was last nudged, kept on this device — so a card can say
   "reminded 3 days ago" and nobody gets asked twice in an afternoon. */
const KEY = 'mf-reminded';
export function readReminded(): Record<string, string> {
  try {
    return JSON.parse(localStorage.getItem(KEY) || '{}');
  } catch {
    return {};
  }
}
export function markReminded(personId: string) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...readReminded(), [personId]: todayISO() }));
    window.dispatchEvent(new Event('mf-reminded'));
  } catch {
    /* a nicety */
  }
}

/** Who has been nudged and when; follows changes made anywhere on the page. */
export function useReminded(): Record<string, string> {
  const [map, setMap] = useState<Record<string, string>>({});
  useEffect(() => {
    const sync = () => setMap(readReminded());
    sync();
    window.addEventListener('mf-reminded', sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener('mf-reminded', sync);
      window.removeEventListener('storage', sync);
    };
  }, []);
  return map;
}

/**
 * A nudge is one tap away. It writes the message for you in the tone you pick,
 * lets you change a word, and hands it to WhatsApp — there is no number stored
 * for a contact, so WhatsApp's own picker chooses who it goes to. Copy and the
 * phone's share sheet cover everything else.
 */
export function RemindSheet({
  target,
  onClose,
  onSettle,
}: {
  target: RemindTarget | null;
  onClose: () => void;
  /** Offered when they have just paid — straight to recording it. */
  onSettle: (t: RemindTarget) => void;
}) {
  const [tone, setTone] = useState<RemindTone>('friendly');
  const [text, setText] = useState('');
  const [copied, setCopied] = useState(false);
  const [seen, setSeen] = useState('');

  const days = target ? daysSince(target.openSince) : null;
  const build = (t: RemindTone) =>
    target
      ? remindMessage(t, {
          name: target.name,
          amountLabel: formatINR(target.amountMinor),
          sinceLabel: target.openSince ? dayLabel(target.openSince) : null,
          days,
        })
      : '';

  if (target && seen !== target.id) {
    setSeen(target.id);
    setTone('friendly');
    setText(build('friendly'));
    setCopied(false);
  }
  useEffect(() => {
    if (!target) setSeen('');
  }, [target]);

  const canShare = typeof navigator !== 'undefined' && 'share' in navigator;

  return (
    <Modal open={!!target} onClose={onClose} title="Send a reminder">
      {target && (
        <div className="space-y-5">
          <div className="flex items-center gap-3">
            <PersonMark name={target.name} color={target.color} size={44} state="credit" image={target.image} />
            <div className="min-w-0">
              <p className="text-[15px] font-semibold truncate">{target.name}</p>
              <p className="muted text-[12.5px]">
                owes you <span className="num font-semibold" style={{ color: 'var(--credit)' }}>{formatINR(target.amountMinor)}</span>
                {days != null && ` · open ${ageLabel(days)}`}
              </p>
            </div>
          </div>

          <div>
            <span className="label">Tone</span>
            <div className="flex gap-2 flex-wrap">
              {TONES.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  className="chip"
                  data-selected={tone === t.key}
                  onClick={() => {
                    setTone(t.key);
                    setText(build(t.key));
                  }}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <label className="label" htmlFor="remind-text">
              Message
            </label>
            <textarea
              id="remind-text"
              className="input"
              rows={4}
              value={text}
              onChange={(e) => setText(e.target.value)}
              style={{ resize: 'vertical', minHeight: '6.5rem', lineHeight: 1.5 }}
            />
          </div>

          <div className="sheet-actions">
            <button
              type="button"
              className="btn btn-ghost shrink-0"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(text);
                  setCopied(true);
                  window.setTimeout(() => setCopied(false), 1600);
                } catch {
                  /* clipboard refused */
                }
              }}
            >
              {copied ? 'Copied ✓' : 'Copy'}
            </button>
            {canShare && (
              <button
                type="button"
                className="btn btn-ghost shrink-0"
                onClick={async () => {
                  try {
                    await navigator.share({ text });
                    markReminded(target.id);
                    onClose();
                  } catch {
                    /* closed the share sheet */
                  }
                }}
              >
                Share
              </button>
            )}
            <a
              className="btn btn-primary flex-1"
              style={{ height: '3rem' }}
              href={`https://wa.me/?text=${encodeURIComponent(text)}`}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                markReminded(target.id);
                window.setTimeout(onClose, 150);
              }}
            >
              Send on WhatsApp
            </a>
          </div>

          <p className="muted text-[12px] text-center -mt-1">
            Already paid?{' '}
            <button type="button" className="underline" style={{ color: 'var(--accent)' }} onClick={() => onSettle(target)}>
              Record it as settled
            </button>
          </p>
        </div>
      )}
    </Modal>
  );
}
