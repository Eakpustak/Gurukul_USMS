// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { useKept } from './kept.js';

afterEach(cleanup);

function Shown({ v }: { v: string | null }) {
  return <p>{useKept(v) ?? 'nothing'}</p>;
}

it('keeps the last value while it goes to null, and follows a new one', () => {
  const { rerender } = render(<Shown v={null} />);
  expect(screen.getByText('nothing')).toBeTruthy();
  rerender(<Shown v="Receipt 7" />);
  expect(screen.getByText('Receipt 7')).toBeTruthy();
  rerender(<Shown v={null} />);
  expect(screen.getByText('Receipt 7')).toBeTruthy();
  rerender(<Shown v="Receipt 9" />);
  expect(screen.getByText('Receipt 9')).toBeTruthy();
});
