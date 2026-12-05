// Pizza Planet - PWA register (incluso in ogni HTML via <script src="/js/pwa-register.js" defer>)
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/service-worker.js')
      .catch(err => console.warn('[PWA] SW registration failed:', err));
  });
}

// Install prompt: se il browser lo supporta, mostriamo un bottone flottante.
// Estetica minimale, personalizzabile in seguito.
let deferredInstallPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
  if (document.getElementById('pwa-install-btn')) return;
  const btn = document.createElement('button');
  btn.id = 'pwa-install-btn';
  btn.textContent = '📲 Installa App';
  btn.style.cssText = 'position:fixed;bottom:16px;right:16px;z-index:9999;background:#e65100;color:#fff;border:none;padding:10px 16px;border-radius:24px;box-shadow:0 4px 12px rgba(0,0,0,0.25);cursor:pointer;font-size:14px;font-weight:600;';
  btn.onclick = async () => {
    if (!deferredInstallPrompt) return;
    deferredInstallPrompt.prompt();
    await deferredInstallPrompt.userChoice;
    deferredInstallPrompt = null;
    btn.remove();
  };
  document.body.appendChild(btn);
});

window.addEventListener('appinstalled', () => {
  const btn = document.getElementById('pwa-install-btn');
  if (btn) btn.remove();
  deferredInstallPrompt = null;
});
