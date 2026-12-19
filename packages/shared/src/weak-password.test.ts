import { describe, expect, it } from 'vitest';
import { PasswordSchema } from './schemas/auth.js';
import { isWeakPassword } from './weak-password.js';

describe('weak passwords', () => {
  it.each([
    'password123',
    'Password@123',
    'P@ssw0rd#2026',
    'Welcome@1234',
    'admin@12345',
    'India@1947!',
    'school@2026',
    'Gurukul@123',
    '9876543210',
    '01011990123',
    'aaaaaaaaaaaa',
    'abcabcabcabc',
    'qwertyuiop',
    '1234567890',
    'zyxwvutsrqp',
    'adminadmin',
    'school@admin1',
    'NewPassword1',
  ])('refuses %s', (p) => {
    expect(isWeakPassword(p)).toBe(true);
    expect(PasswordSchema.safeParse(p).success).toBe(false);
  });

  it.each([
    'correct-horse-battery',
    'long enough pw',
    'mango tree behind school',
    'Rk7#vq2Lm9xT',
    'purple ladder 42 cricket',
    'ourteachersingsloud',
    'k4mn-p7qr-x2yz',
  ])('allows %s', (p) => {
    expect(isWeakPassword(p)).toBe(false);
  });
});
