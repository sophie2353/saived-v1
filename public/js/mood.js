/**
 * SAIVED V1 - Controlador de Moods Cristal 3D (js/moods.js)
 * 0 clics: Blanco + Púrpura (original)
 * 1 clic: Púrpura Real + Blanco (purple-vivid)
 * 2 clics: Rojo Láser + Negro Carbón (crimson-dark)
 */
(() => {
  const THEMES = ['original', 'purple-vivid', 'crimson-dark'];

  function aplicarTema(theme) {
    const valid = THEMES.includes(theme) ? theme : 'original';
    document.documentElement.setAttribute('data-theme', valid);
    localStorage.setItem('saived_mood', valid);
    const metaTheme = document.getElementById('meta-theme-color');
    if (metaTheme) {
      metaTheme.setAttribute('content', valid === 'crimson-dark' ? '#ff002b' : '#a855f7');
    }


    const btnLabel = document.getElementById('student-mood-label');
    if (btnLabel) {
      if (valid === 'crimson-dark') {
        btnLabel.textContent = 'Mood Activo: Rojo / Negro';
      } else if (valid === 'purple-vivid') {
        btnLabel.textContent = 'Mood Activo: Púrpura / Blanco';
      } else {
        btnLabel.textContent = 'Mood Activo: Blanco + Púrpura';
      }
    }
  }

  window.saivedToggleCrimson = function () {
    const current = localStorage.getItem('saived_mood') || 'original';
    const next = current === 'crimson-dark' ? 'original' : 'crimson-dark';
    aplicarTema(next);
  };

  window.saivedCycleMood = function () {
    const current = localStorage.getItem('saived_mood') || 'original';
    const next = THEMES[(THEMES.indexOf(current) + 1) % THEMES.length];
    aplicarTema(next);
  };

  // Aplica de inmediato para evitar parpadeos
  aplicarTema(localStorage.getItem('saived_mood') || 'original');

  document.addEventListener('DOMContentLoaded', () => {
    const rail = document.createElement('button');
    rail.type = 'button';
    rail.id = 'mood-vertical-switcher';
    rail.className = 'mood-vertical-rail';
    rail.title = 'Cambiar Mood (Blanco+Púrpura / Púrpura / Rojo+Negro)';
    rail.innerHTML = '<span class="mood-vertical-thumb"></span>';
    rail.addEventListener('click', window.saivedCycleMood);
    document.body.appendChild(rail);
  });
})();
