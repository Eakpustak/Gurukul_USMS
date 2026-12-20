import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { Avatar, initials } from './Avatar.js';
import { Button } from './Button.js';
import { Dialog, DialogContent } from './Dialog.js';
import { Field, Input } from './Input.js';
import { ThemeProvider, ThemeSwitch } from './Theme.js';

afterEach(cleanup);

describe('ui', () => {
  it('initials take first + last word', () => {
    expect(initials('Meera Kumari Das')).toBe('MD');
    expect(initials('aarav')).toBe('A');
  });

  it('Avatar is decorative (screen readers read the name next to it)', () => {
    const { container } = render(<Avatar name="Meera Das" />);
    expect(container.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
  });

  it('loading Button is disabled and busy', () => {
    render(<Button loading>Save</Button>);
    const b = screen.getByRole('button', { name: 'Save' });
    expect(b).toHaveProperty('disabled', true);
    expect(b.getAttribute('aria-busy')).toBe('true');
  });

  it('Field links label, input and error', () => {
    render(
      <Field label="Email" error="Enter a valid email">
        {(p) => <Input {...p} />}
      </Field>,
    );
    const input = screen.getByLabelText('Email');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(document.getElementById(input.getAttribute('aria-describedby')!)?.textContent).toBe(
      'Enter a valid email',
    );
  });

  it('ThemeSwitch sets data-theme on <html>', () => {
    render(
      <ThemeProvider>
        <ThemeSwitch />
      </ThemeProvider>,
    );
    fireEvent.click(screen.getByRole('radio', { name: 'Light' }));
    expect(document.documentElement.dataset.theme).toBe('light');
    fireEvent.click(screen.getByRole('radio', { name: 'Dark' }));
    expect(document.documentElement.dataset.theme).toBe('dark');
  });
});

describe('Button asChild', () => {
  it('renders a single child even while loading (Radix Slot requirement)', () => {
    render(
      <Button asChild loading>
        <a href="/x">Go</a>
      </Button>,
    );
    expect(screen.getByRole('link', { name: 'Go' }).getAttribute('aria-busy')).toBe('true');
  });
});

describe('Dialog', () => {
  // Opened by state, as every page does, so Radix has no trigger to go back to.
  function Page({ unmount }: { unmount: boolean }) {
    const [open, setOpen] = useState(false);
    return (
      <>
        <button onClick={() => setOpen(true)}>Add</button>
        {open || !unmount ? (
          <Dialog open={open} onOpenChange={setOpen}>
            <DialogContent title="Add a class">
              <input autoFocus aria-label="Name" />
            </DialogContent>
          </Dialog>
        ) : null}
      </>
    );
  }
  for (const unmount of [true, false])
    it(`gives focus back to the button that opened it (${unmount ? 'unmounted' : 'kept'})`, async () => {
      render(<Page unmount={unmount} />);
      const add = screen.getByRole('button', { name: 'Add' });
      add.focus();
      fireEvent.click(add);
      const name = await screen.findByLabelText('Name');
      await waitFor(() => expect(document.activeElement).toBe(name));
      fireEvent.keyDown(name, { key: 'Escape' });
      await waitFor(() => expect(document.activeElement).toBe(add));
    });

  it('gives focus back when a loading dialog was swapped for the real one', async () => {
    function Swap() {
      const [state, setState] = useState<'off' | 'loading' | 'ready'>('off');
      const close = () => setState('off');
      return (
        <>
          <button onClick={() => setState('loading')}>Rules</button>
          {state === 'loading' ? (
            <Dialog key="a" open onOpenChange={close}>
              <DialogContent title="Rules">
                <button onClick={() => setState('ready')}>Loaded</button>
              </DialogContent>
            </Dialog>
          ) : state === 'ready' ? (
            <Dialog key="b" open onOpenChange={close}>
              <DialogContent title="Rules">
                <input autoFocus aria-label="Days" />
              </DialogContent>
            </Dialog>
          ) : null}
        </>
      );
    }
    render(<Swap />);
    const rules = screen.getByRole('button', { name: 'Rules' });
    rules.focus();
    fireEvent.click(rules);
    const loaded = await screen.findByRole('button', { name: 'Loaded' });
    loaded.focus();
    fireEvent.click(loaded);
    const days = await screen.findByLabelText('Days');
    await waitFor(() => expect(document.activeElement).toBe(days));
    fireEvent.keyDown(days, { key: 'Escape' });
    await waitFor(() => expect(document.activeElement).toBe(rules));
  });
});
