/* OrbitApply Companion — content script.
 * Scans ATS form fields on the page and offers "Fill with OrbitApply",
 * delegating semantic field mapping to the LOCAL ONNX engine over localhost. */

(() => {
  if (window.__orbitCompanionMounted) return;
  window.__orbitCompanionMounted = true;

  function scanFields() {
    return Array.from(document.querySelectorAll('input, textarea, select'))
      .filter((el) => el.type !== 'hidden' && el.type !== 'password')
      .slice(0, 60)
      .map((el, i) => ({
        index: i,
        tag: el.tagName.toLowerCase(),
        type: el.type || '',
        name: el.name || '',
        id: el.id || '',
        label:
          el.labels?.[0]?.innerText?.trim().slice(0, 120) ||
          el.closest('label')?.innerText?.trim().slice(0, 120) ||
          el.getAttribute('aria-label') ||
          el.placeholder ||
          '',
      }));
  }

  function injectButton() {
    if (!scanFields().length) return;
    if (document.getElementById('orbit-fill-btn')) return;
    const btn = document.createElement('button');
    btn.id = 'orbit-fill-btn';
    btn.textContent = 'Fill with OrbitApply';
    Object.assign(btn.style, {
      position: 'fixed', bottom: '24px', right: '24px', zIndex: 2147483647,
      padding: '10px 16px', borderRadius: '8px', border: 'none',
      background: '#0066CC', color: '#fff', font: '600 13px system-ui',
      cursor: 'pointer', boxShadow: '0 4px 14px rgba(0,102,204,.35)',
    });
    btn.onclick = async () => {
      btn.textContent = 'Mapping fields…';
      const res = await chrome.runtime.sendMessage({ type: 'ORBIT_FILL_REQUEST', fields: scanFields() });
      if (!res?.ok) {
        btn.textContent = 'Engine offline — start OrbitApply';
        setTimeout(() => (btn.textContent = 'Fill with OrbitApply'), 3000);
        return;
      }
      const mapping = res.mapping?.mapping || {};
      const els = document.querySelectorAll('input, textarea, select');
      let filled = 0;
      Object.entries(mapping).forEach(([idx, value]) => {
        const el = els[Number(idx)];
        if (el && value != null && el.type !== 'file') {
          el.value = String(value);
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
          filled++;
        }
      });
      btn.textContent = `Filled ${filled} fields ✓`;
      setTimeout(() => (btn.textContent = 'Fill with OrbitApply'), 3000);
    };
    document.body.appendChild(btn);
  }

  // Forms render lazily on most ATS portals — observe and retry.
  injectButton();
  new MutationObserver(() => injectButton()).observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
})();
