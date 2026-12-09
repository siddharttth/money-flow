'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Modal } from './ui';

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

/** Throws a plain-language error unless the file is something we can use as a photo. */
export function checkImageFile(file: File) {
  if (!/^image\/(png|jpe?g|webp|gif|heic|heif|avif)$/i.test(file.type)) {
    throw new Error('Choose a PNG, JPEG or WebP image');
  }
  if (file.size > MAX_INPUT_BYTES) throw new Error('That image is too large');
}

/** Draws a chosen square of an image at 160px and returns it as a WebP (JPEG where unsupported) data URL. */
function renderSquare(img: CanvasImageSource, sx: number, sy: number, side: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not process the image');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, side, side, 0, 0, SIZE, SIZE);
  let url = canvas.toDataURL('image/webp', 0.85);
  if (!url.startsWith('data:image/webp')) url = canvas.toDataURL('image/jpeg', 0.85);
  return url;
}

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

  const [cropFile, setCropFile] = useState<File | null>(null);

  /* Choosing a photo opens the cropper; only its result is handed on. */
  function pick(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      checkImageFile(file);
      setCropFile(file);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not use that image');
    } finally {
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
        onChange={(e) => pick(e.target.files?.[0])}
      />
      <PhotoCropper
        file={cropFile}
        shape={rounded === 'full' ? 'round' : 'square'}
        onCancel={() => setCropFile(null)}
        onApply={(url) => {
          onChange(url);
          setCropFile(null);
        }}
      />
    </div>
  );
}


/**
 * Choose which part of a photo to keep. The photo sits under a circle (or a
 * rounded square, for categories): drag it to move, pinch, scroll or use the
 * slider to zoom. What is inside the shape is what is saved, at 160px.
 */
export function PhotoCropper({
  file,
  shape,
  onCancel,
  onApply,
}: {
  file: File | null;
  shape: 'round' | 'square';
  onCancel: () => void;
  onApply: (dataUrl: string) => void;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [error, setError] = useState<string | null>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d: number; z: number } | null>(null);
  const V = useRef(Math.min(288, typeof window === 'undefined' ? 288 : window.innerWidth - 80)).current;

  useEffect(() => {
    setImg(null);
    setError(null);
    if (!file) {
      setUrl(null);
      return;
    }
    const u = URL.createObjectURL(file);
    setUrl(u);
    const el = new Image();
    el.onload = () => {
      const s0 = Math.max(V / el.naturalWidth, V / el.naturalHeight);
      setZoom(1);
      setPos({ x: (V - el.naturalWidth * s0) / 2, y: (V - el.naturalHeight * s0) / 2 });
      setImg(el);
    };
    el.onerror = () => setError('That image could not be read');
    el.src = u;
    return () => URL.revokeObjectURL(u);
  }, [file, V]);

  const base = img ? Math.max(V / img.naturalWidth, V / img.naturalHeight) : 1;
  const scale = base * zoom;

  /* The photo always covers the whole frame; it can be moved but never off it. */
  const clamp = (x: number, y: number, s: number) => {
    if (!img) return { x, y };
    return {
      x: Math.min(0, Math.max(V - img.naturalWidth * s, x)),
      y: Math.min(0, Math.max(V - img.naturalHeight * s, y)),
    };
  };

  /* Zooming holds the centre of the frame still. */
  function setZoomAround(next: number) {
    if (!img) return;
    const z = Math.min(4, Math.max(1, next));
    const sOld = base * zoom;
    const sNew = base * z;
    const cx = (V / 2 - pos.x) / sOld;
    const cy = (V / 2 - pos.y) / sOld;
    setZoom(z);
    setPos(clamp(V / 2 - cx * sNew, V / 2 - cy * sNew, sNew));
  }

  function apply() {
    if (!img) return;
    try {
      const side = V / scale;
      onApply(renderSquare(img, -pos.x / scale, -pos.y / scale, side));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not use that image');
    }
  }

  return (
    <Modal open={!!file} onClose={onCancel} title="Crop photo">
      <div className="space-y-5">
        <div
          className="crop-frame"
          style={{ width: V, height: V, touchAction: 'none' }}
          onPointerDown={(e) => {
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (pointers.current.size === 2) {
              const [a, b] = [...pointers.current.values()];
              pinch.current = { d: Math.hypot(a.x - b.x, a.y - b.y), z: zoom };
            }
          }}
          onPointerMove={(e) => {
            const p = pointers.current.get(e.pointerId);
            if (!p || !img) return;
            if (pointers.current.size === 2 && pinch.current) {
              pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
              const [a, b] = [...pointers.current.values()];
              setZoomAround(pinch.current.z * (Math.hypot(a.x - b.x, a.y - b.y) / pinch.current.d));
              return;
            }
            const dx = e.clientX - p.x;
            const dy = e.clientY - p.y;
            pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
            setPos((cur) => clamp(cur.x + dx, cur.y + dy, scale));
          }}
          onPointerUp={(e) => {
            pointers.current.delete(e.pointerId);
            pinch.current = null;
          }}
          onPointerCancel={(e) => {
            pointers.current.delete(e.pointerId);
            pinch.current = null;
          }}
          onWheel={(e) => setZoomAround(zoom * Math.exp(-e.deltaY * 0.0016))}
        >
          {img && url && (
            // eslint-disable-next-line @next/next/no-img-element -- a local preview, not a served asset
            <img
              src={url}
              alt=""
              draggable={false}
              style={{
                position: 'absolute',
                left: 0,
                top: 0,
                width: img.naturalWidth,
                height: img.naturalHeight,
                maxWidth: 'none',
                transformOrigin: '0 0',
                transform: `translate(${pos.x}px, ${pos.y}px) scale(${scale})`,
                userSelect: 'none',
              }}
            />
          )}
          {!img && !error && <span className="muted text-[13px] absolute inset-0 flex items-center justify-center">Loading…</span>}
          {/* What is inside the shape is what is kept. */}
          <span className="crop-hole" data-shape={shape} aria-hidden />
        </div>

        <div>
          <label className="label" htmlFor="crop-zoom">
            Zoom
          </label>
          <input
            id="crop-zoom"
            type="range"
            min={1}
            max={4}
            step={0.01}
            value={zoom}
            onChange={(e) => setZoomAround(Number(e.target.value))}
            className="crop-range"
            disabled={!img}
          />
          <p className="muted text-[12px] mt-2">Drag to move · pinch or scroll to zoom</p>
        </div>

        {error && (
          <p className="text-sm" style={{ color: 'var(--danger)' }} role="alert">
            {error}
          </p>
        )}

        <div className="sheet-actions">
          <button type="button" className="btn btn-ghost shrink-0" onClick={onCancel}>
            Cancel
          </button>
          <button
            type="button"
            className="btn btn-ghost shrink-0"
            disabled={!img}
            onClick={() => {
              if (!img) return;
              setZoom(1);
              setPos({ x: (V - img.naturalWidth * base) / 2, y: (V - img.naturalHeight * base) / 2 });
            }}
          >
            Reset
          </button>
          <button type="button" className="btn btn-primary flex-1" disabled={!img} onClick={apply}>
            Use photo
          </button>
        </div>
      </div>
    </Modal>
  );
}
