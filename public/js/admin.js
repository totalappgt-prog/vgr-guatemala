'use strict';

(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  document.addEventListener('DOMContentLoaded', () => {
    const sidebar = $('#adminSidebar');
    const backdrop = $('#adminBackdrop');
    const btn = $('#adminMenuBtn');
    if (btn && sidebar) {
      btn.addEventListener('click', () => {
        sidebar.classList.toggle('open');
        if (backdrop) backdrop.classList.toggle('open');
      });
    }
    if (backdrop) {
      backdrop.addEventListener('click', () => {
        if (sidebar) sidebar.classList.remove('open');
        backdrop.classList.remove('open');
      });
    }

    $$('form[data-confirm]').forEach((form) => {
      form.addEventListener('submit', (e) => {
        const msg = form.getAttribute('data-confirm') || '¿Confirmar acción?';
        if (!window.confirm(msg)) e.preventDefault();
      });
    });

    $$('.alert-close').forEach((b) => {
      b.addEventListener('click', () => {
        const alert = b.closest('.admin-alert');
        if (alert) alert.remove();
      });
    });

    $$('.admin-alert').forEach((alert) => {
      setTimeout(() => {
        alert.style.transition = 'opacity .4s';
        alert.style.opacity = '0';
        setTimeout(() => alert.remove(), 450);
      }, 7000);
    });

    $$('input[type="file"][data-preview]').forEach((input) => {
      input.addEventListener('change', () => {
        const target = $(input.dataset.preview);
        const file = input.files && input.files[0];
        if (!target || !file) return;
        const url = URL.createObjectURL(file);
        target.src = url;
      });
    });

    $$('[data-copy]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const value = btn.dataset.copy;
        try {
          await navigator.clipboard.writeText(value);
          const old = btn.textContent;
          btn.textContent = 'Copiado ✓';
          setTimeout(() => { btn.textContent = old; }, 1600);
        } catch (_) {
          window.prompt('Copia la URL:', value);
        }
      });
    });
  });
})();
