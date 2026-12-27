const $ = (id) => document.getElementById(id);

function show(card) {
  for (const id of ['statusCard', 'pairCard', 'offlineCard']) {
    $(id).style.display = id === card ? 'block' : 'none';
  }
}

async function refresh() {
  let res = null;
  try {
    res = await chrome.runtime.sendMessage({ type: 'orbit-status' });
  } catch {
    res = null;
  }
  // Calm offline state — never raw fetch errors. The backend being down is a
  // normal, expected situation (the user hasn't launched the desktop app yet).
  if (!res || res.error === 'backend-offline' || res.online === false) {
    show('offlineCard');
    return;
  }
  if (!res?.paired) {
    show('pairCard');
    return;
  }
  show('statusCard');
  $('statusText').textContent = 'Connected to resume-scan';
  $('profileHint').innerHTML = res.profile
    ? 'Filling as <span class="profile-name">' + escapeHtml(res.profile) + '</span>' + (res.email ? ' &middot; ' + escapeHtml(res.email) : '')
    : 'No active profile — set one in the dashboard.';
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

$('pairBtn').addEventListener('click', async () => {
  const code = $('codeInput').value.trim().toUpperCase();
  $('pairError').textContent = '';
  if (code.length !== 6) {
    $('pairError').textContent = 'Enter all 6 characters.';
    return;
  }
  $('pairBtn').disabled = true;
  const res = await chrome.runtime.sendMessage({ type: 'orbit-pair', code });
  $('pairBtn').disabled = false;
  if (res?.ok) {
    refresh();
  } else {
    $('pairError').textContent = res?.error ?? 'Pairing failed.';
  }
});

$('unpairBtn').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: 'orbit-unpair' });
  refresh();
});

$('codeInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') $('pairBtn').click();
});

refresh();
