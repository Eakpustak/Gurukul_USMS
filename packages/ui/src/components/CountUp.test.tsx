import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CountUp } from './CountUp.js';

const motion = (reduce: boolean) =>
  vi.stubGlobal('matchMedia', () => ({ matches: reduce }) as MediaQueryList);
const shown = (c: HTMLElement) => c.querySelector('[aria-hidden]')!.lastElementChild!.textContent;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('CountUp', () => {
  it('counts up to the number, while screen readers get the real one at once', async () => {
    motion(false);
    const { container } = render(<CountUp value={120} />);
    expect(shown(container)).toBe('0');
    expect(screen.getByText('120', { selector: '.sr-only' })).toBeTruthy();
    await waitFor(() => expect(shown(container)).toBe('120'), { timeout: 2000 });
  });

  it('does not count again when the number changes', async () => {
    motion(false);
    const { container, rerender } = render(<CountUp value={5} />);
    await new Promise((r) => setTimeout(r, 900)); // well past the 600 ms
    rerender(<CountUp value={9} />);
    expect(shown(container)).toBe('9');
  });

  it('shows the number at once for people who asked for less motion', () => {
    motion(true);
    const { container } = render(<CountUp value={12300} format={(n) => `₹${n / 100}`} />);
    expect(shown(container)).toBe('₹123');
  });
});
