/** Tema claro/oscuro. El script del <head> lo aplica antes de pintar para evitar parpadeos. */
export const CLAVE_TEMA = 'estac-tema';

export const esOscuro = () => typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark';

export function alternarTema() {
  const nuevo = esOscuro() ? 'light' : 'dark';
  document.documentElement.dataset.theme = nuevo;
  try {
    localStorage.setItem(CLAVE_TEMA, nuevo);
  } catch {
    /* sin almacenamiento: vale solo para esta visita */
  }
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', nuevo === 'dark' ? '#060a11' : '#0d1726');
  window.dispatchEvent(new Event('tema'));
  return nuevo === 'dark';
}
