import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Dropdown, DropdownItem } from './Dropdown';

describe('Dropdown keyboard interaction', () => {
  it('opens from the keyboard, invokes actions, and restores focus on Escape', async () => {
    const user = userEvent.setup();
    const action = vi.fn();
    render(<Dropdown trigger={<button>Project actions</button>}><DropdownItem onClick={action}>Export project</DropdownItem></Dropdown>);
    const trigger = screen.getByRole('button', { name: 'Project actions' });
    trigger.focus();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('menuitem', { name: 'Export project' })).toBe(document.activeElement);
    await user.keyboard('{Enter}');
    expect(action).toHaveBeenCalledOnce();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('menu')).toBeTruthy();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});
