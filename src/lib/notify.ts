// browser notifications for long-running operations. the product's core loops
// run for minutes; users should not have to babysit the tab to learn outcomes.
// deliberately conservative: fires only when the tab is hidden (the user
// watching the screen already knows), and never without a permission grant
// the user explicitly gave.
let permissionAsked = false;

export async function ensureNotificationPermission(): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  const current: NotificationPermission = Notification.permission;
  if (current === 'granted') return true;
  if (current === 'denied') return false;
  if (permissionAsked) return false;
  permissionAsked = true;
  try {
    return (await Notification.requestPermission()) === 'granted';
  } catch {
    return false;
  }
}

export function notifyWhenHidden(title: string, body: string): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  if (!document.hidden) return;
  try {
    new Notification(title, { body, icon: '/favicon.ico' });
  } catch {
    // some platforms require a service worker for notifications — a silent
    // no-op is honest; the in-app state already carries the outcome
  }
}
