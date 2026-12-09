import { describe, expect, it } from 'vitest';
import { imageField, updatePersonSchema } from '@/lib/validation';

describe('imageField', () => {
  it('accepts a small png/jpeg/webp data URL, and null to remove', () => {
    expect(imageField.safeParse('data:image/webp;base64,AAAA').success).toBe(true);
    expect(imageField.safeParse('data:image/jpeg;base64,AAAA==').success).toBe(true);
    expect(imageField.safeParse(null).success).toBe(true);
    expect(imageField.safeParse(undefined).success).toBe(true);
  });

  it('refuses other types, other schemes and oversized pictures', () => {
    expect(imageField.safeParse('data:image/svg+xml;base64,AAAA').success).toBe(false);
    expect(imageField.safeParse('https://example.com/a.png').success).toBe(false);
    expect(imageField.safeParse('data:text/html;base64,AAAA').success).toBe(false);
    expect(imageField.safeParse(`data:image/png;base64,${'A'.repeat(90_000)}`).success).toBe(false);
  });

  it('is accepted on a person update', () => {
    expect(updatePersonSchema.safeParse({ image: 'data:image/png;base64,AAAA' }).success).toBe(true);
  });
});
