import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Avatar, initials } from './Avatar.js';
import { Button } from './Button.js';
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
