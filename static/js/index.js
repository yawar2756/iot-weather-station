    async function updateStatus() {
      const badge = document.getElementById('device-status-badge');
      try {
        const response = await fetch('/api/station');
        const data = await response.json();

        if (data.status === 'online') {
          badge.className = 'badge badge-success';
          badge.innerHTML = '<span class="badge-dot pulse"></span> Campus sensor online';
        } else {
          badge.className = 'badge badge-success';
          badge.innerHTML = '<span class="badge-dot pulse"></span> Hardware-free mode';
        }
      } catch (error) {
        badge.className = 'badge badge-warning';
        badge.innerHTML = '<span class="badge-dot pulse"></span> Virtual station available';
      }
    }

    updateStatus();
    setInterval(updateStatus, 60000);

    // Service Worker Registration
    if ('serviceWorker' in navigator) {
      window.addEventListener('load', () => {
        navigator.serviceWorker.register('/static/service-worker.js')
          .then((reg) => console.log('[SW] Registered:', reg.scope))
          .catch((err) => console.warn('[SW] Registration failed:', err));
      });
    }
  
