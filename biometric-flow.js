// One automatic attempt for the remembered account at each native app opening.
// Cancelling never schedules another prompt on the same access screen.
export function createBiometricAutoPrompt(email, enabled = true) {
  const remembered = String(email || '').trim().toLowerCase();
  let attempted = false;
  return status => {
    if (!enabled || attempted || !remembered || !status.visible || !status.available || !status.enabled || String(status.email || '').trim().toLowerCase() !== remembered) return false;
    attempted = true;
    return true;
  };
}
