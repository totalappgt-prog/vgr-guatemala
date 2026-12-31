'use strict';

(function () {
  const CART_KEY = 'vgr_cart_v1';
  const COOKIE_KEY = 'vgr_cookie_consent';
  let catalog = null;
  let shopSettings = { shippingCapital: 35, shippingInterior: 65, freeShippingFrom: 1000 };

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const money = (n) => 'Q' + Number(n || 0).toLocaleString('es-GT', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  const esc = (v) => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const keyOf = (id, color) => `${id}||${color || ''}`;

  function getCart() {
    try {
      const raw = JSON.parse(localStorage.getItem(CART_KEY) || '[]');
      return Array.isArray(raw)
        ? raw.filter((x) => x && x.id && Number(x.qty) > 0).map((x) => ({ id: x.id, qty: Number(x.qty), color: x.color || '' }))
        : [];
    } catch (_) {
      return [];
    }
  }

  function saveCart(cart) {
    localStorage.setItem(CART_KEY, JSON.stringify(cart));
    syncCart();
  }

  function detailed() {
    if (!catalog) return [];
    const map = new Map(catalog.map((p) => [p.id, p]));
    return getCart().map((x) => ({ ...x, key: keyOf(x.id, x.color), product: map.get(x.id) })).filter((x) => x.product);
  }

  async function loadCatalog() {
    if (catalog) return catalog;
    try {
      const res = await fetch('/api/products', { headers: { Accept: 'application/json' } });
      const data = await res.json();
      catalog = data.products || [];
      shopSettings = { ...shopSettings, ...(data.settings || {}) };
    } catch (_) {
      catalog = [];
    }
    return catalog;
  }

  function toast(message, type) {
    let el = $('#vgrToast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'vgrToast';
      document.body.appendChild(el);
    }
    el.className = 'vgr-toast show ' + (type || '');
    el.textContent = message;
    clearTimeout(toast._t);
    toast._t = setTimeout(() => { el.className = 'vgr-toast'; }, 2600);
  }

  function cartCount() {
    return getCart().reduce((s, x) => s + Number(x.qty), 0);
  }

  function updateCount() {
    const n = cartCount();
    $$('#cartCount').forEach((el) => { el.textContent = n; });
    $$('#cartDrawerCount').forEach((el) => { el.textContent = '(' + n + ')'; });
    const cartBtn = $('#cartOpen');
    if (cartBtn) cartBtn.setAttribute('aria-label', `Abrir carrito, ${n} artículo${n === 1 ? '' : 's'}`);
  }

  function drawerItemHTML(item) {
    const p = item.product;
    return `<div class="cart-item" data-key="${esc(item.key)}">
      <img src="${esc(p.image)}" alt="${esc(p.name)}">
      <div class="cart-item-main">
        <strong>${esc(p.name)}</strong>
        <small>${esc(p.category)} · ${money(p.price)}${item.color ? ' · Color: ' + esc(item.color) : ''}</small>
        <div class="cart-item-foot">
          <div class="qty-mini">
            <button type="button" data-cart-minus="${esc(item.key)}" aria-label="Restar">−</button>
            <em>${item.qty}</em>
            <button type="button" data-cart-plus="${esc(item.key)}" aria-label="Sumar">+</button>
          </div>
          <button type="button" class="remove-item" data-cart-remove="${esc(item.key)}" aria-label="Quitar">✕</button>
        </div>
      </div>
      <span class="cart-item-price">${money(p.price * item.qty)}</span>
    </div>`;
  }

  function renderDrawer() {
    const body = $('#cartDrawerBody');
    if (!body) return;
    const items = detailed();
    if (!items.length) {
      body.innerHTML = `<div class="cart-empty"><p>Tu carrito está vacío.</p><a href="/tienda" class="btn btn-primary btn-block">Ver productos</a></div>`;
      const foot = $('#cartDrawerFoot');
      if (foot) foot.hidden = true;
      return;
    }
    body.innerHTML = items.map(drawerItemHTML).join('');
    const foot = $('#cartDrawerFoot');
    if (foot) foot.hidden = false;
    const subtotal = items.reduce((s, x) => s + x.product.price * x.qty, 0);
    const st = $('#cartSubtotal');
    if (st) st.textContent = money(subtotal);
  }

  function renderCheckout() {
    const wrap = $('#checkoutItems');
    if (!wrap) return;
    const items = detailed();
    const grid = $('#checkoutGrid');
    const empty = $('#cartEmptyPage');
    if (!items.length) {
      if (grid) grid.hidden = true;
      if (empty) empty.hidden = false;
      return;
    }
    if (grid) grid.hidden = false;
    if (empty) empty.hidden = true;

    wrap.innerHTML = items.map((item) => {
      const p = item.product;
      return `<div class="checkout-item">
        <img src="${esc(p.image)}" alt="${esc(p.name)}">
        <div>
          <strong>${esc(p.name)}</strong>
          <small>${money(p.price)} c/u${item.color ? ' · Color: ' + esc(item.color) : ''}</small>
          <div class="qty-mini">
            <button type="button" data-cart-minus="${esc(item.key)}" aria-label="Restar">−</button>
            <em>${item.qty}</em>
            <button type="button" data-cart-plus="${esc(item.key)}" aria-label="Sumar">+</button>
          </div>
        </div>
        <span>${money(p.price * item.qty)}</span>
        <button type="button" class="remove-item" data-cart-remove="${esc(item.key)}" aria-label="Quitar">✕</button>
      </div>`;
    }).join('');

    const subtotal = items.reduce((s, x) => s + x.product.price * x.qty, 0);
    const listSubtotal = items.reduce((s, x) => s + (x.product.priceBefore || x.product.price) * x.qty, 0);
    const discount = Math.max(0, listSubtotal - subtotal);
    const method = ($('input[name="shippingMethod"]:checked') || {}).value || 'capital';
    const base = method === 'capital' ? Number(shopSettings.shippingCapital) : Number(shopSettings.shippingInterior);
    const free = shopSettings.freeShippingAll === true || (Number(shopSettings.freeShippingFrom) > 0 && subtotal >= Number(shopSettings.freeShippingFrom));
    const shipping = free ? 0 : (Number.isFinite(base) ? base : 0);

    $('#sumSubtotal').textContent = money(listSubtotal);
    const discountRow = $('#sumDiscountRow');
    if (discount > 0) {
      discountRow.hidden = false;
      $('#sumDiscount').textContent = '-' + money(discount);
    } else {
      discountRow.hidden = true;
    }
    $('#sumShipping').textContent = shipping === 0 ? 'Gratis' : money(shipping);
    $('#sumTotal').textContent = money(subtotal + shipping);
  }

  function syncCart() {
    updateCount();
    renderDrawer();
    renderCheckout();
  }

  function addToCart(id, qty, color) {
    if (!catalog) return;
    const product = catalog.find((p) => p.id === id);
    if (!product) { toast('Producto no disponible', 'error'); return; }
    if (!product.available) { toast('Este producto está agotado', 'error'); return; }
    const colors = Array.isArray(product.colors) ? product.colors : [];
    let selected = String(color || '').trim();
    if (colors.length) {
      if (!colors.some((c) => c.name === selected)) selected = colors[0].name;
    } else {
      selected = '';
    }
    const cart = getCart();
    const existing = cart.find((x) => x.id === id && (x.color || '') === selected);
    const nextQty = Math.min(20, Number(product.stock) || 20, (existing ? existing.qty : 0) + qty);
    if (existing) existing.qty = nextQty;
    else cart.push({ id, color: selected, qty: Math.min(qty, Number(product.stock) || 20) });
    saveCart(cart);
    toast('Agregado al carrito' + (selected ? ' · ' + selected : ''));
    openCart();
  }

  function setQty(key, delta) {
    const cart = getCart();
    const item = cart.find((x) => keyOf(x.id, x.color) === key);
    if (!item) return;
    const product = catalog ? catalog.find((p) => p.id === item.id) : null;
    const max = Math.min(20, product ? Number(product.stock) || 20 : 20);
    item.qty = Math.max(1, Math.min(max, item.qty + delta));
    saveCart(cart);
  }

  function removeItem(key) {
    saveCart(getCart().filter((x) => keyOf(x.id, x.color) !== key));
  }

  function openCart() {
    const drawer = $('#cartDrawer');
    const overlay = $('#cartOverlay');
    if (!drawer) return;
    drawer.classList.add('open');
    drawer.setAttribute('aria-hidden', 'false');
    overlay.classList.add('open');
    overlay.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
  }

  function closeCart() {
    const drawer = $('#cartDrawer');
    const overlay = $('#cartOverlay');
    if (!drawer) return;
    drawer.classList.remove('open');
    drawer.setAttribute('aria-hidden', 'true');
    overlay.classList.remove('open');
    overlay.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
  }

  function initHeader() {
    const menu = $('#mobileMenu');
    const toggle = $('#menuToggle');
    const close = $('#menuClose');
    if (toggle && menu) {
      toggle.addEventListener('click', () => {
        menu.classList.add('open');
        menu.setAttribute('aria-hidden', 'false');
        document.body.style.overflow = 'hidden';
      });
    }
    if (close && menu) {
      close.addEventListener('click', () => {
        menu.classList.remove('open');
        menu.setAttribute('aria-hidden', 'true');
        document.body.style.overflow = '';
      });
    }

    const search = $('#searchOverlay');
    const openSearch = () => {
      if (!search) return;
      search.classList.add('open');
      search.setAttribute('aria-hidden', 'false');
      const input = $('input[type="search"]', search);
      if (input) setTimeout(() => input.focus(), 100);
      document.body.style.overflow = 'hidden';
    };
    const closeSearch = () => {
      if (!search) return;
      search.classList.remove('open');
      search.setAttribute('aria-hidden', 'true');
      document.body.style.overflow = '';
    };
    const so = $('#searchOpen');
    const sc = $('#searchClose');
    if (so) so.addEventListener('click', openSearch);
    if (sc) sc.addEventListener('click', closeSearch);
    if (search) search.addEventListener('click', (e) => { if (e.target === search) closeSearch(); });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeSearch();
        closeCart();
        if (menu) { menu.classList.remove('open'); menu.setAttribute('aria-hidden', 'true'); }
        document.body.style.overflow = '';
      }
    });

    const cartOpen = $('#cartOpen');
    const cartClose = $('#cartClose');
    const overlay = $('#cartOverlay');
    const cont = $('#cartContinue');
    if (cartOpen) cartOpen.addEventListener('click', openCart);
    if (cartClose) cartClose.addEventListener('click', closeCart);
    if (overlay) overlay.addEventListener('click', closeCart);
    if (cont) cont.addEventListener('click', closeCart);

    $$('[data-autosubmit]').forEach((select) => {
      select.addEventListener('change', () => {
        if (select.form) select.form.submit();
      });
    });

    const toTop = $('#toTop');
    if (toTop) {
      window.addEventListener('scroll', () => {
        toTop.classList.toggle('show', window.scrollY > 600);
      }, { passive: true });
      toTop.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
    }
  }

  function initCookies() {
    const banner = $('#cookieBanner');
    if (!banner) return;
    const saved = localStorage.getItem(COOKIE_KEY);
    if (!saved) {
      banner.hidden = false;
      banner.classList.add('show');
      document.body.classList.add('cookie-open');
    }
    const accept = $('#cookieAccept');
    const reject = $('#cookieReject');
    const close = (value) => {
      localStorage.setItem(COOKIE_KEY, value);
      banner.classList.remove('show');
      banner.hidden = true;
      document.body.classList.remove('cookie-open');
    };
    if (accept) accept.addEventListener('click', () => close('accepted'));
    if (reject) reject.addEventListener('click', () => close('rejected'));
  }

  function initAddButtons() {
    document.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-add]');
      if (btn) {
        e.preventDefault();
        let qty = 1;
        if (btn.dataset.qtySource) {
          const input = $(btn.dataset.qtySource);
          if (input) qty = Math.max(1, Math.min(20, parseInt(input.value, 10) || 1));
        }
        let color = '';
        if (btn.dataset.colorSource) {
          const colorInput = $(btn.dataset.colorSource);
          if (colorInput) color = colorInput.value;
        }
        addToCart(btn.dataset.add, qty, color);
        if (btn.dataset.buyNow) {
          setTimeout(() => { window.location.href = '/carrito'; }, 220);
        }
        return;
      }
      const plus = e.target.closest('[data-cart-plus]');
      if (plus) { setQty(plus.dataset.cartPlus, 1); return; }
      const minus = e.target.closest('[data-cart-minus]');
      if (minus) { setQty(minus.dataset.cartMinus, -1); return; }
      const rem = e.target.closest('[data-cart-remove]');
      if (rem) { removeItem(rem.dataset.cartRemove); return; }
    });
  }

  function initProductPage() {
    const minus = $('[data-qty-minus]');
    const plus = $('[data-qty-plus]');
    const input = $('#qtyInput');
    if (input) {
      const clamp = () => {
        const max = parseInt(input.max, 10) || 20;
        input.value = Math.max(1, Math.min(max, parseInt(input.value, 10) || 1));
      };
      if (minus) minus.addEventListener('click', () => { input.value = Math.max(1, (parseInt(input.value, 10) || 1) - 1); });
      if (plus) plus.addEventListener('click', () => { const max = parseInt(input.max, 10) || 20; input.value = Math.min(max, (parseInt(input.value, 10) || 1) + 1); });
      input.addEventListener('change', clamp);
    }
    const main = $('#mainProductImage');
    const mainWrap = $('#productMainImg');
    const thumbs = $$('.thumb');
    const sources = thumbs.map((t) => t.dataset.gallerySrc);
    const counter = $('#carouselCounter');
    const lightbox = $('#productLightbox');
    const lightboxImg = $('#lightboxImage');
    let index = 0;

    function setImage(i) {
      if (!sources.length) return;
      index = (i + sources.length) % sources.length;
      if (main) main.src = sources[index];
      if (lightboxImg) lightboxImg.src = sources[index];
      if (counter) counter.textContent = `${index + 1} / ${sources.length}`;
      thumbs.forEach((t, ti) => t.classList.toggle('active', ti === index));
    }

    thumbs.forEach((thumb, i) => thumb.addEventListener('click', () => setImage(i)));
    const prevBtn = $('[data-carousel-prev]');
    const nextBtn = $('[data-carousel-next]');
    if (prevBtn) prevBtn.addEventListener('click', (e) => { e.stopPropagation(); setImage(index - 1); });
    if (nextBtn) nextBtn.addEventListener('click', (e) => { e.stopPropagation(); setImage(index + 1); });

    if (mainWrap && sources.length) {
      mainWrap.addEventListener('click', (e) => {
        if (e.target.closest('button')) return;
        openLightbox();
      });
      mainWrap.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openLightbox(); } });
      let touchX = null;
      mainWrap.addEventListener('touchstart', (e) => { touchX = e.touches[0].clientX; }, { passive: true });
      mainWrap.addEventListener('touchend', (e) => {
        if (touchX === null) return;
        const delta = e.changedTouches[0].clientX - touchX;
        if (Math.abs(delta) > 40) setImage(index + (delta < 0 ? 1 : -1));
        touchX = null;
      }, { passive: true });
    }

    function openLightbox() {
      if (!lightbox) return;
      lightbox.classList.add('open');
      lightbox.setAttribute('aria-hidden', 'false');
      document.body.style.overflow = 'hidden';
    }
    function closeLightbox() {
      if (!lightbox) return;
      lightbox.classList.remove('open');
      lightbox.setAttribute('aria-hidden', 'true');
      document.body.style.overflow = '';
    }
    const closeBtn = $('#lightboxClose');
    if (closeBtn) closeBtn.addEventListener('click', closeLightbox);
    if (lightbox) lightbox.addEventListener('click', (e) => { if (e.target === lightbox) closeLightbox(); });
    const lbPrev = $('#lightboxPrev');
    const lbNext = $('#lightboxNext');
    if (lbPrev) lbPrev.addEventListener('click', (e) => { e.stopPropagation(); setImage(index - 1); });
    if (lbNext) lbNext.addEventListener('click', (e) => { e.stopPropagation(); setImage(index + 1); });
    document.addEventListener('keydown', (e) => {
      if (!lightbox || !lightbox.classList.contains('open')) return;
      if (e.key === 'Escape') closeLightbox();
      if (e.key === 'ArrowLeft') setImage(index - 1);
      if (e.key === 'ArrowRight') setImage(index + 1);
    });

    const colorInput = $('#selectedColor');
    const colorName = $('#selectedColorName');
    const colorInline = $('#selectedColorInline');
    $$('.color-swatch').forEach((swatch) => {
      swatch.addEventListener('click', () => {
        const value = swatch.dataset.color || '';
        if (colorInput) colorInput.value = value;
        if (colorName) colorName.textContent = value;
        if (colorInline) colorInline.textContent = value;
        $$('.color-swatch').forEach((s) => s.classList.remove('active'));
        swatch.classList.add('active');
      });
    });
  }

  function initCheckout() {
    const form = $('#checkoutForm');
    if (!form) return;
    $$('input[name="shippingMethod"]').forEach((r) => r.addEventListener('change', renderCheckout));

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errorBox = $('#checkoutError');
      const submit = $('#checkoutSubmit');
      const items = detailed();
      const showError = (msg) => {
        if (!errorBox) return;
        errorBox.textContent = msg;
        errorBox.hidden = false;
        errorBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
      };
      errorBox.hidden = true;

      if (!items.length) return showError('Tu carrito está vacío.');
      const data = new FormData(form);
      const payload = {
        name: String(data.get('name') || '').trim(),
        phone: String(data.get('phone') || '').trim(),
        email: String(data.get('email') || '').trim(),
        nit: String(data.get('nit') || '').trim(),
        shippingMethod: String(data.get('shippingMethod') || 'capital'),
        address: String(data.get('address') || '').trim(),
        department: String(data.get('department') || '').trim(),
        municipality: String(data.get('municipality') || '').trim(),
        notes: String(data.get('notes') || '').trim(),
        paymentMethod: String(data.get('paymentMethod') || 'transferencia'),
        website: String(data.get('website') || ''),
        terms: data.get('terms') === 'on',
        items: items.map((x) => ({ id: x.product.id, qty: x.qty, color: x.color || '' }))
      };
      if (!payload.name || payload.name.length < 3) return showError('Escribe tu nombre completo.');
      if (payload.phone.replace(/\D/g, '').length < 8) return showError('Escribe un teléfono válido.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(payload.email)) return showError('Escribe un correo electrónico válido.');
      if (!payload.address || payload.address.length < 6) return showError('Escribe una dirección de entrega completa.');
      if (!payload.department) return showError('Selecciona tu departamento.');
      if (!payload.municipality) return showError('Indica tu municipio o zona.');
      if (!payload.terms) return showError('Debes aceptar los términos y condiciones para continuar.');

      submit.disabled = true;
      const original = submit.innerHTML;
      submit.innerHTML = 'Registrando pedido...';
      try {
        const res = await fetch('/api/orders', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(payload)
        });
        const json = await res.json();
        if (!res.ok || !json.ok) throw new Error(json.error || 'No se pudo registrar el pedido.');
        localStorage.removeItem(CART_KEY);
        window.location.href = json.redirect;
      } catch (err) {
        showError(err.message || 'No se pudo registrar el pedido. Inténtalo de nuevo.');
        submit.disabled = false;
        submit.innerHTML = original;
      }
    });
  }

  function initContact() {
    const form = $('#contactForm');
    if (!form) return;
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errorBox = $('#contactError');
      const successBox = $('#contactSuccess');
      const submit = $('#contactSubmit');
      errorBox.hidden = true;
      successBox.hidden = true;
      const data = new FormData(form);
      const payload = {
        name: String(data.get('name') || '').trim(),
        email: String(data.get('email') || '').trim(),
        phone: String(data.get('phone') || '').trim(),
        message: String(data.get('message') || '').trim(),
        website: String(data.get('website') || '')
      };
      if (!payload.name || !payload.email || payload.message.length < 5) {
        errorBox.textContent = 'Completa tu nombre, correo y mensaje.';
        errorBox.hidden = false;
        return;
      }
      submit.disabled = true;
      const original = submit.innerHTML;
      submit.innerHTML = 'Enviando...';
      try {
        const res = await fetch('/api/contacto', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify(payload)
        });
        const json = await res.json();
        if (!res.ok || !json.ok) throw new Error(json.error || 'No se pudo enviar el mensaje.');
        successBox.textContent = json.message || 'Mensaje enviado. Te responderemos pronto.';
        successBox.hidden = false;
        form.reset();
      } catch (err) {
        errorBox.textContent = err.message;
        errorBox.hidden = false;
      } finally {
        submit.disabled = false;
        submit.innerHTML = original;
      }
    });
  }

  function initCompleteOrder() {
    if (document.querySelector('[data-order-complete]')) {
      localStorage.removeItem(CART_KEY);
    }
  }

  document.addEventListener('DOMContentLoaded', async () => {
    initHeader();
    initCookies();
    initAddButtons();
    initProductPage();
    initCheckout();
    initContact();
    initCompleteOrder();
    await loadCatalog();
    syncCart();
  });
})();
