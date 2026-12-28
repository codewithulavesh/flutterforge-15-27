import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import userEvent from '@testing-library/user-event';
import Navbar2 from './navbar2';
vi.mock('@/services/supabase', () => ({ isSupabaseConfigured: false }));
vi.mock('@/stores/auth.store', () => ({ useAuthStore: (selector: (state: {session: null}) => unknown) => selector({ session: null }) }));
beforeEach(() => {vi.stubGlobal('matchMedia', () => ({matches:true,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}}));});
afterEach(() => {cleanup();vi.unstubAllGlobals();});
function setup() {render(<MemoryRouter><Navbar2 /></MemoryRouter>);return userEvent.setup();}
it('opens a real product panel and restores keyboard focus on Escape', async () => {
 const user=setup();const trigger=screen.getByRole('button',{name:'Products'});
 await user.click(trigger);expect(trigger.getAttribute('aria-expanded')).toBe('true');
 expect(screen.getByRole('link',{name:/Product overview/}).getAttribute('href')).toBe('/products');
 await user.keyboard('{Escape}');expect(trigger.getAttribute('aria-expanded')).toBe('false');expect(document.activeElement).toBe(trigger);
});
it('renders mobile resources below their trigger and closes on outside interaction',async()=>{
 const user=setup();await user.click(screen.getByRole('button',{name:'Open menu'}));
 const nav=screen.getByRole('navigation',{name:'Mobile navigation'});
 await user.click(within(nav).getByRole('button',{name:'Resources'}));
 expect(within(nav).getByRole('link',{name:/Documentation/}).getAttribute('href')).toBe('/docs');
 expect(within(nav).getByRole('link',{name:'Open studio'}).getAttribute('href')).toBe('/dashboard');
 fireEvent.pointerDown(document.body);expect(screen.queryByRole('navigation',{name:'Mobile navigation'})).toBeNull();
});
