import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ResizeHandle } from './ResizeHandle';

describe('workspace resizing', () => {
  it('supports keyboard resizing with bounds and endpoint shortcuts', () => {
    const onChange = vi.fn();
    render(<ResizeHandle label="Chat width" min={300} max={560} value={550} onChange={onChange} />);
    const handle = screen.getByRole('separator', { name: 'Chat width' });
    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenLastCalledWith(560);
    fireEvent.keyDown(handle, { key: 'Home' });
    expect(onChange).toHaveBeenLastCalledWith(300);
    fireEvent.keyDown(handle, { key: 'End' });
    expect(onChange).toHaveBeenLastCalledWith(560);
  });
  it('expands the bottom panel upward', () => {
    const onChange = vi.fn();
    render(<ResizeHandle label="Output height" horizontal min={120} max={420} value={220} onChange={onChange} />);
    fireEvent.keyDown(screen.getByRole('separator', { name: 'Output height' }), { key: 'ArrowUp' });
    expect(onChange).toHaveBeenCalledWith(240);
  });
});
