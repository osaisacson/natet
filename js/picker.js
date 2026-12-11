// Lägg upp: rutan Bild eller video öppnar telefonens bildväljare (bildbiblioteket, kameran eller filer).
// Webbläsaren tillåter bara att väljaren öppnas direkt när man trycker, så det här anropas i klick-hanteraren.
// Valda filer sparas här tills formuläret (Compose) hämtar dem - eller kommer som händelsen 'media-picked'.
let input = null;
let pending = null;

export function openMediaPicker() {
  if (!input) {
    input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*,video/*';
    input.multiple = true;
    input.hidden = true;
    input.addEventListener('change', () => {
      const files = [...(input.files || [])];
      input.value = '';
      if (!files.length) return;
      pending = files;
      dispatchEvent(new Event('media-picked'));
    });
    document.body.appendChild(input);
  }
  pending = null;
  input.click();
}

export function takePicked() {
  const f = pending;
  pending = null;
  return f;
}
