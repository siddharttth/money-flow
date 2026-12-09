'use client';

import { useRef, useState, type ReactNode } from 'react';

/*
 * PICTURES FOR PEOPLE AND CATEGORIES
 * ----------------------------------
 * A photo straight off a phone is several megabytes; an avatar is drawn at 48
 * pixels. So the file never leaves the browser at that size: it is cropped to
 * a centred square, shrunk to 160px and re-encoded, which comes to a few
 * kilobytes. That small data URL is what the API stores (see `imageField` in
 * lib/validation.ts) and what every list sends back, so there is no separate
 * file store to run, and no second request per avatar.
 */

const SIZE = 160;
const MAX_INPUT_BYTES = 12 * 1024 * 1024;

/** Crops to a centred square, scales to 160px, returns a WebP (JPEG where unsupported) data URL. */
export async function fileToAvatar(file: File): Promise<string> {
  if (!/^image\/(png|jpe?g|webp|gif|heic|heif|avif)$/i.test(file.type)) {
    throw new Error('Choose a PNG, JPEG or WebP image');
  }
  if (file.size > MAX_INPUT_BYTES) throw new Error('That image is too large');

  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('That image could not be read');
  });
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not process the image');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    bitmap,
    (bitmap.width - side) / 2,
    (bitmap.height - side) / 2,
    side,
    side,
    0,
    0,
    SIZE,
    SIZE,
  );
  bitmap.close();

  let url = canvas.toDataURL('image/webp', 0.85);
  if (!url.startsWith('data:image/webp')) url = canvas.toDataURL('image/jpeg', 0.85);
  return url;
}

/**
 * Choose, replace or remove a picture. `value` is what is shown now (the saved
 * picture, or the one just chosen); `onChange` gets a new data URL, or null to
 * remove. The caller decides when to send it — this only prepares it.
 */
export function ImagePicker({
  value,
  onChange,
  fallback,
  size = 72,
  rounded = 'full',
  label = 'Photo',
}: {
  value: string | null;
  onChange: (next: string | null) => void;
  /** What shows when there is no picture — the initials or the glyph. */
  fallback: ReactNode;
  size?: number;
  rounded?: 'full' | 'lg';
  label?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      onChange(await fileToAvatar(file));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not use that image');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  }

  return (
    <div>
      <span className="label">{label}</span>
      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={() => input.current?.click()}
          className={`relative shrink-0 overflow-hidden group ${rounded === 'full' ? 'rounded-full' : 'rounded-2xl'}`}
          style={{ width: size, height: size }}
          aria-label={value ? 'Change photo' : 'Upload a photo'}
        >
          {value ? (
            // eslint-disable-next-line @next/next/no-img-element -- a small data URL
            <img src={value} alt="" className="w-full h-full object-cover" />
          ) : (
            <span className="w-full h-full flex items-center justify-center">{fallback}</span>
          )}
          <span
            className="absolute inset-0 flex items-center justify-center opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100 transition-opacity"
            style={{ background: 'rgba(0,0,0,0.5)', color: '#fff' }}
            aria-hidden
          >
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M4 8h3l1.5-2h7L17 8h3v11H4zM12 17a3.5 3.5 0 100-7 3.5 3.5 0 000 7z" />
            </svg>
          </span>
        </button>

        <div className="flex flex-col items-start gap-1.5">
          <div className="flex gap-2">
            <button type="button" className="btn btn-ghost" onClick={() => input.current?.click()} disabled={busy}>
              {busy ? 'Preparing…' : value ? 'Change' : 'Upload'}
            </button>
            {value && (
              <button type="button" className="btn btn-danger" onClick={() => onChange(null)} disabled={busy}>
                Remove
              </button>
            )}
          </div>
          <p className="muted text-[11.5px]">PNG, JPEG or WebP. Cropped to a square.</p>
        </div>
      </div>
      {error && (
        <p className="text-[12.5px] mt-2" style={{ color: 'var(--danger)' }}>
          {error}
        </p>
      )}
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="sr-only"
        tabIndex={-1}
        onChange={(e) => void pick(e.target.files?.[0])}
      />
    </div>
  );
}
