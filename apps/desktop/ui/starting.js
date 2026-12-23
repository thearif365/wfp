// Start-up page: shows what the app is doing, or why it could not start.
const error = new URLSearchParams(location.search).get('error');
if (error) {
  document.getElementById('spinner').hidden = true;
  document.getElementById('status').textContent = 'The program could not start.';
  const box = document.getElementById('error');
  box.textContent = error;
  box.hidden = false;
} else if (window.desktop) {
  window.desktop.onStatus((text) => { document.getElementById('status').textContent = text; });
}
