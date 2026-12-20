import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { DataTable } from './DataTable.js';
import { Segmented } from './Segmented.js';
import { TableScroll } from './TableScroll.js';

afterEach(cleanup);
beforeAll(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  );
});

function Filter() {
  const [v, setV] = useState('a');
  return (
    <Segmented
      label="Show"
      options={[
        { value: 'a', label: 'All' },
        { value: 'b', label: 'Waiting', count: 3 },
        { value: 'c', label: 'Done' },
      ]}
      value={v}
      onChange={setV}
    />
  );
}

describe('Segmented', () => {
  it('moves and picks with the arrow keys, round the ends', () => {
    render(<Filter />);
    const tabs = screen.getAllByRole('tab');
    tabs[0]!.focus();
    fireEvent.keyDown(tabs[0]!, { key: 'ArrowRight' });
    expect(document.activeElement).toBe(tabs[1]);
    expect(tabs[1]!.getAttribute('aria-selected')).toBe('true');
    expect(tabs.map((x) => x.tabIndex)).toEqual([-1, 0, -1]);
    fireEvent.keyDown(tabs[1]!, { key: 'End' });
    fireEvent.keyDown(tabs[2]!, { key: 'ArrowRight' });
    expect(tabs[0]!.getAttribute('aria-selected')).toBe('true');
  });

  it('keeps one stop for Tab when nothing is chosen', () => {
    render(
      <Segmented
        label="Show"
        options={[
          { value: 'a', label: 'A' },
          { value: 'b', label: 'B' },
        ]}
        value={'x' as 'a'}
        onChange={() => {}}
      />,
    );
    expect(screen.getAllByRole('tab').map((x) => x.tabIndex)).toEqual([0, -1]);
  });
});

describe('TableScroll', () => {
  const table = (
    <table>
      <caption>Dues</caption>
    </table>
  );
  it('is a named stop only while the table slides', () => {
    render(<TableScroll data-testid="box">{table}</TableScroll>);
    expect(screen.getByTestId('box').hasAttribute('tabindex')).toBe(false);
    cleanup();
    const wide = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(500);
    render(<TableScroll>{table}</TableScroll>);
    expect(screen.getByRole('region', { name: 'Dues' }).tabIndex).toBe(0);
    wide.mockRestore();
  });
});

describe('DataTable', () => {
  it('opens a row once from its button, and names cells for the phone cards', () => {
    const open = vi.fn();
    render(
      <DataTable
        caption="Log"
        columns={[
          { header: 'When', accessorKey: 'when' },
          { header: 'Who', accessorKey: 'who' },
        ]}
        data={[{ id: '1', when: 'Now', who: 'Asha' }]}
        getRowId={(r) => r.id}
        onRowClick={open}
        renderExpanded={() => 'more'}
        expandedId="1"
      />,
    );
    const button = screen.getByRole('button', { name: 'Details' });
    expect(button.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(button);
    expect(open).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Asha').closest('td')!.dataset.label).toBe('Who');
  });
});
