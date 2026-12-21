import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Dialog, DialogContent, FormActions } from './Dialog.js';
import { DateInput } from './Pickers.js';
import { Select, Textarea } from './Input.js';

afterEach(cleanup);

function Day({
  start = '2026-12-09',
  said = vi.fn(),
  ...p
}: {
  start?: string;
  said?: (v: string) => void;
  min?: string;
  max?: string;
  className?: string;
}) {
  const [v, setV] = useState(start);
  return (
    <DateInput
      {...p}
      aria-label="Day"
      value={v}
      onChange={(x) => {
        setV(x);
        said(x);
      }}
    />
  );
}
const field = () => screen.getByRole<HTMLInputElement>('textbox', { name: 'Day' });
const type = (text: string) => {
  fireEvent.change(field(), { target: { value: text } });
  fireEvent.blur(field());
};

describe('DateInput', () => {
  it('a date that is not one never leaves the old date to be saved', () => {
    const said = vi.fn();
    render(<Day said={said} />);
    type('31/02/2026');
    expect(said).toHaveBeenLastCalledWith('');
    expect(field().value).toBe('31/02/2026');
    expect(field().checkValidity()).toBe(false);
    type('28/02/2026');
    expect(said).toHaveBeenLastCalledWith('2026-02-28');
    expect(field().checkValidity()).toBe(true);
  });

  it('keeps to min and max like the browser’s own field', () => {
    render(<Day min="2026-12-01" max="2026-12-31" />);
    expect(field().checkValidity()).toBe(true);
    type('01/01/2027');
    expect(field().validationMessage).toBe('Choose 31/12/2026 or earlier');
  });

  it('width goes to the box, so the calendar button stays inside it', () => {
    render(<Day className="h-9 w-40" />);
    expect(field().parentElement!.className).toContain('w-40');
    expect(field().className).toContain('h-9');
    expect(field().className).not.toContain('w-40');
  });
});

describe('form parts', () => {
  it('Select is the device’s own chooser', () => {
    render(
      <Select aria-label="Class" defaultValue="b" className="h-9">
        <option value="a">A</option>
        <option value="b">B</option>
      </Select>,
    );
    expect(screen.getByRole<HTMLSelectElement>('combobox', { name: 'Class' }).value).toBe('b');
  });

  it('buttons stay in view in a dialog and are a plain row on a page', () => {
    const row = (
      <FormActions>
        <button>Save</button>
      </FormActions>
    );
    const page = render(row);
    expect(screen.getByText('Save').parentElement!.className).not.toContain('sticky');
    page.unmount();
    render(
      <Dialog open>
        <DialogContent title="Change">{row}</DialogContent>
      </Dialog>,
    );
    expect(screen.getByText('Save').parentElement!.className).toContain('sticky');
  });
});

it('a text box is as tall as its rows, never the height of a one-line field', () => {
  render(<Textarea aria-label="Note" rows={4} />);
  const box = screen.getByRole('textbox', { name: 'Note' });
  expect(box.getAttribute('rows')).toBe('4');
  expect(box.className).toContain('h-auto');
  expect(box.className).not.toMatch(/(^|\s)(touch:)?h-1[02](\s|$)/);
});

describe('movement (UX-016)', () => {
  it('a dialog and its dim layer carry the in and out movement', () => {
    render(
      <Dialog open>
        <DialogContent title="Move">x</DialogContent>
      </Dialog>,
    );
    const panel = screen.getByRole('dialog');
    expect(panel.className).toContain('motion-dialog');
    expect(panel.getAttribute('data-state')).toBe('open');
    expect(document.querySelector('.motion-overlay')).not.toBeNull();
  });
});
