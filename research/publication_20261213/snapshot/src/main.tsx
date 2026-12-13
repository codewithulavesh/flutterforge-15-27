import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.tsx';
import { DesktopUpdateButton } from './components/DesktopUpdateButton';
import './index.css';
import './styles/saas.css';
// Load public base styles before their shared theme, including lazy routes.
import './pages/lime-landing.css';
import './pages/agents-landing.css';
import './pages/public-help.css';
import './components/landing/PromptLauncher3.css';
import './components/landing/LimeCarousel.css';
import './features/auth/auth-landing.css';
import './features/auth/auth-scene.css';
import './features/workspace/workspace-shell.css';
import './styles/product-polish.css';
import './styles/india-public.css';
import './styles/india-app.css';
import './styles/india-system.css';
import './styles/home-type.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    <DesktopUpdateButton />
  </StrictMode>
);
