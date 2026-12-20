// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { useShowMore } from './ShowMore.js';

afterEach(cleanup);

function List({ n }: { n: number }) {
  const { rows, more } = useShowMore(Array.from({ length: n }, (_, i) => i));
  return (
    <>
      <ul>
        {rows.map((r) => (
          <li key={r}>{r}</li>
        ))}
      </ul>
      {more}
    </>
  );
}

it('draws a long list a part at a time and keeps the focus at the end', () => {
  render(<List n={60} />);
  expect(screen.getAllByRole('listitem')).toHaveLength(25);
  fireEvent.click(screen.getByRole('button', { name: 'Show 25 more' }));
  expect(screen.getAllByRole('listitem')).toHaveLength(50);
  fireEvent.click(screen.getByRole('button', { name: 'Show 10 more' }));
  expect(screen.getAllByRole('listitem')).toHaveLength(60);
  expect(screen.queryByRole('button')).toBeNull();
  expect(document.activeElement?.textContent).toBe('60 of 60 shown');
});

it('says nothing under a list that fits', () => {
  render(<List n={25} />);
  expect(screen.getAllByRole('listitem')).toHaveLength(25);
  expect(screen.queryByRole('status')).toBeNull();
});
