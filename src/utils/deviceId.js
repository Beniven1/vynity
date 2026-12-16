export function getDeviceId() {
  if (typeof window === 'undefined') return 'server';
  try {
    let id = localStorage.getItem('vynity_device_id');
    if (!id) {
      id = 'dev_' + Date.now().toString(36) + Math.random().toString(36).substring(2, 9);
      localStorage.setItem('vynity_device_id', id);
    }
    return id;
  } catch {
    return 'dev_' + Math.random().toString(36).substring(2, 9);
  }
}
