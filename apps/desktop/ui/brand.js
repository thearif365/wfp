// The built-in branding on the desktop app's own pages (logo, name, tagline, colour, support contact).
window.showBrand = (b) => {
  if (!b) return;
  const $ = (id) => document.getElementById(id);
  if ($('brandName')) $('brandName').textContent = b.name;
  if ($('brandTagline') && b.tagline) { $('brandTagline').textContent = b.tagline; $('brandTagline').hidden = false; }
  if ($('brandLogo') && b.logo) { $('brandLogo').src = b.logo; $('brandLogo').hidden = false; }
  if (b.color) document.documentElement.style.setProperty('--accent', b.color);
  const contact = [b.supportPhone, b.supportEmail, b.supportWebsite].filter(Boolean).join(' · ');
  if ($('support') && contact) $('support').textContent = 'Support: ' + contact;
  document.title = b.name;
};
if (window.desktop) window.desktop.info().then((i) => i && window.showBrand(i.brand)).catch(() => {});
