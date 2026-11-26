import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';

// Register VitePWA Service Worker (autoUpdate + full offline asset & dictionary precaching)
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  registerSW({
    immediate: true,
    onOfflineReady() {
      // Offline precache complete; zero telemetry logged externally
    },
  });
}

createRoot(document.getElementById('root')!).render(<App />);
