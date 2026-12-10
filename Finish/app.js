import {
  INITIAL_PRODUCTS,
  CATEGORIES_DATA,
  TRANSLATIONS,
  FREE_SHIPPING_THRESHOLD,
  SHIPPING_FEE,
  ADMIN_PHONE
} from './data.js';

import {
  isSoleAdminPhone,
  normalizePhone,
  fetchProductsFromStore,
  seedInitialProductsToFirebase,
  saveProductAdmin,
  deleteProductAdmin,
  registerCustomerAccount,
  loginCustomerAccount,
  logoutAccount,
  getCachedSession,
  subscribeAuth,
  createOrderRecord,
  fetchUserOrders,
  fetchAllOrdersAdmin,
  updateOrderStatusAdmin,
  fetchAllCustomersAdmin,
  subscribeNewsletterEmail,
  firebaseStatus
} from './firebase-config.js';

// ==================== STATE ====================
const state = {
  lang: localStorage.getItem('velora_lang') || 'en',
  products: [...INITIAL_PRODUCTS],
  cart: JSON.parse(localStorage.getItem('velora_cart') || '[]'),
  wishlist: JSON.parse(localStorage.getItem('velora_wishlist') || '[]'),
  currentUser: getCachedSession(),
  route: 'home',
  pdpProductId: null,
  pdpSelectedSize: null,
  pdpSelectedColorIdx: 0,
  promoDiscount: 0,
  filters: {
    category: 'all',
    sizes: [],
    colorHex: null,
    maxPrice: 6000,
    sort: 'newest',
    search: ''
  },
  adminTab: 'products'
};

// ==================== HELPERS ====================
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function t(key) {
  return (TRANSLATIONS[state.lang] && TRANSLATIONS[state.lang][key]) || TRANSLATIONS.en[key] || key;
}

function pTitle(product) {
  return state.lang === 'ar' ? (product.titleAr || product.titleEn) : product.titleEn;
}

function pDesc(product) {
  return state.lang === 'ar' ? (product.descAr || product.descEn) : product.descEn;
}

function pFabric(product) {
  return state.lang === 'ar' ? (product.fabricAr || product.fabricEn) : product.fabricEn;
}

function translateCategory(cat) {
  const map = {
    'New Arrivals': 'cat_new',
    Men: 'cat_men',
    Women: 'cat_women',
    Kids: 'cat_kids',
    Accessories: 'cat_accessories'
  };
  return map[cat] ? t(map[cat]) : cat;
}

function formatPrice(amount) {
  const num = Number(amount || 0).toLocaleString(state.lang === 'ar' ? 'ar-EG' : 'en-US');
  return `${num} ${t('currency')}`;
}

function refreshIcons() {
  if (window.lucide && typeof window.lucide.createIcons === 'function') {
    window.lucide.createIcons();
  }
}

function showToast(msg) {
  const container = $('#toast-container');
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    setTimeout(() => el.remove(), 250);
  }, 2800);
}

function saveCart() {
  localStorage.setItem('velora_cart', JSON.stringify(state.cart));
  updateBadges();
}

function saveWishlist() {
  localStorage.setItem('velora_wishlist', JSON.stringify(state.wishlist));
  updateBadges();
}

function updateBadges() {
  const totalQty = state.cart.reduce((sum, item) => sum + item.qty, 0);
  const cartBadge = $('#cart-count');
  const bottomBadge = $('#bottom-cart-count');
  [cartBadge, bottomBadge].forEach((b) => {
    if (!b) return;
    b.textContent = totalQty;
    b.classList.toggle('hidden', totalQty === 0);
  });

  const wishBadge = $('#wishlist-count');
  if (wishBadge) {
    wishBadge.textContent = state.wishlist.length;
    wishBadge.classList.toggle('hidden', state.wishlist.length === 0);
  }

  const isAdmin = isSoleAdminPhone(state.currentUser?.phone);
  const adminDot = $('#admin-indicator');
  const mobileAdminLink = $('#mobile-admin-link');
  if (adminDot) adminDot.classList.toggle('hidden', !isAdmin);
  if (mobileAdminLink) mobileAdminLink.classList.toggle('hidden', !isAdmin);
}

// ==================== LANGUAGE & RTL ====================
function applyLanguage() {
  const isAr = state.lang === 'ar';
  document.documentElement.lang = isAr ? 'ar' : 'en';
  document.documentElement.dir = isAr ? 'rtl' : 'ltr';
  localStorage.setItem('velora_lang', state.lang);

  const langBtnLabel = $('#lang-label');
  if (langBtnLabel) langBtnLabel.textContent = isAr ? 'EN' : 'AR';

  $$('[data-i18n]').forEach((el) => {
    const key = el.dataset.i18n;
    const val = t(key);
    if (val.includes('<')) el.innerHTML = val;
    else el.textContent = val;
  });

  $$('[data-i18n-placeholder]').forEach((el) => {
    el.placeholder = t(el.dataset.i18nPlaceholder);
  });

  renderAllActiveViews();
}

// ==================== ROUTER ====================
function navigate(route, opts = {}) {
  if (route === 'admin' && !isSoleAdminPhone(state.currentUser?.phone)) {
    showToast(
      state.lang === 'ar'
        ? `الدخول مقصور على المتحكم الوحيد ${ADMIN_PHONE}`
        : `Access restricted to sole store controller ${ADMIN_PHONE}`
    );
    route = 'profile';
  }

  state.route = route;

  if (route === 'shop') {
    if (opts.cat !== undefined) state.filters.category = opts.cat;
    if (opts.sort !== undefined) state.filters.sort = opts.sort;
  }

  if (route === 'pdp' && opts.productId) {
    state.pdpProductId = opts.productId;
    const prod = state.products.find((p) => p.id === opts.productId);
    if (prod) {
      state.pdpSelectedSize = prod.sizes?.[0] || 'M';
      state.pdpSelectedColorIdx = 0;
    }
  }

  $$('.view').forEach((v) => v.classList.remove('active'));
  const targetView = $(`#view-${route}`);
  if (targetView) targetView.classList.add('active');

  // Mobile sticky PDP bar visibility
  const stickyBar = $('#pdp-sticky-bar');
  if (stickyBar) stickyBar.classList.toggle('hidden', route !== 'pdp');

  // Mobile bottom nav active highlight
  $$('.bottom-nav-item').forEach((btn) => {
    const target = btn.dataset.bottomNav;
    btn.classList.toggle('active', target === route);
  });

  // Update URL hash cleanly
  let hash = `#${route}`;
  if (route === 'shop') hash = `#shop/${encodeURIComponent(state.filters.category)}`;
  if (route === 'pdp' && state.pdpProductId) hash = `#product/${state.pdpProductId}`;
  if (location.hash !== hash) history.replaceState(null, '', hash);

  closeMobileNav();
  renderAllActiveViews();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderAllActiveViews() {
  renderHomeView();
  if (state.route === 'shop') renderShopView();
  if (state.route === 'pdp') renderPdpView();
  if (state.route === 'checkout') renderCheckoutView();
  if (state.route === 'profile') renderProfileView();
  if (state.route === 'admin') renderAdminView();
  renderCartDrawer();
  updateBadges();
  refreshIcons();
}

// ==================== PRODUCT CARD COMPONENT ====================
function createProductCardHTML(product) {
  const isWished = state.wishlist.includes(product.id);
  const img1 = product.images?.[0] || '';
  const img2 = product.images?.[1] || img1;
  const swatches = (product.colors || [])
    .slice(0, 4)
    .map((c) => `<span class="swatch-dot" style="background:${c.hex}" title="${state.lang === 'ar' ? c.nameAr : c.nameEn}"></span>`)
    .join('');

  return `
    <article class="product-card" data-product-id="${product.id}">
      <div class="product-media" data-open-pdp="${product.id}">
        <img class="img-primary" src="${img1}" alt="${pTitle(product)}" loading="lazy" />
        <img class="img-secondary" src="${img2}" alt="${pTitle(product)}" loading="lazy" />
        <div class="product-badges">
          ${product.isNew ? `<span class="tag-pill">${state.lang === 'ar' ? 'جديد' : 'NEW'}</span>` : ''}
          ${product.comparePrice ? `<span class="tag-pill accent">${state.lang === 'ar' ? 'عرض' : 'SALE'}</span>` : ''}
        </div>
        <button class="wishlist-card-btn ${isWished ? 'active' : ''}" data-toggle-wish="${product.id}" aria-label="Wishlist">
          <i data-lucide="heart"></i>
        </button>
        <div class="product-quick-actions">
          <button class="quick-btn" data-quick-view="${product.id}">${t('quick_view')}</button>
          <button class="quick-btn" data-quick-add="${product.id}">${t('add_to_cart')}</button>
        </div>
      </div>
      <div class="product-info">
        <div class="product-meta-row">
          <span>${translateCategory(product.category)}</span>
          <span>${product.stock > 0 ? '' : t('out_of_stock')}</span>
        </div>
        <h3 class="product-title" data-open-pdp="${product.id}">${pTitle(product)}</h3>
        <div class="product-price-row">
          <span>${formatPrice(product.price)}</span>
          ${product.comparePrice ? `<span class="price-compare">${formatPrice(product.comparePrice)}</span>` : ''}
        </div>
        <div class="product-swatches">${swatches}</div>
      </div>
    </article>
  `;
}

// ==================== 1. HOME VIEW ====================
function renderHomeView() {
  const catGrid = $('#featured-categories-grid');
  if (catGrid) {
    catGrid.innerHTML = CATEGORIES_DATA.map((c) => `
      <div class="category-card" data-route="shop" data-cat="${c.id}">
        <img src="${c.image}" alt="${state.lang === 'ar' ? c.ar : c.en}" loading="lazy" />
        <div class="category-card-overlay">
          <span>${state.lang === 'ar' ? c.countLabelAr : c.countLabelEn}</span>
          <h3>${state.lang === 'ar' ? c.ar : c.en}</h3>
        </div>
      </div>
    `).join('');
  }

  const trendingGrid = $('#trending-products-grid');
  if (trendingGrid) {
    const trending = state.products.filter((p) => p.isTrending).slice(0, 8);
    trendingGrid.innerHTML = trending.map(createProductCardHTML).join('');
  }
}

// ==================== 2. SHOP / CATALOG VIEW ====================
function getFilteredProducts() {
  const { category, sizes, colorHex, maxPrice, sort, search } = state.filters;
  let list = [...state.products];

  if (category && category !== 'all') {
    if (category === 'New Arrivals') {
      list = list.filter((p) => p.category === 'New Arrivals' || p.isNew);
    } else {
      list = list.filter((p) => p.category === category || p.audience === category);
    }
  }

  if (sizes.length > 0) {
    list = list.filter((p) => sizes.some((s) => (p.sizes || []).includes(s)));
  }

  if (colorHex) {
    list = list.filter((p) => (p.colors || []).some((c) => c.hex.toLowerCase() === colorHex.toLowerCase()));
  }

  list = list.filter((p) => Number(p.price) <= Number(maxPrice));

  if (search.trim()) {
    const q = search.trim().toLowerCase();
    list = list.filter(
      (p) =>
        p.titleEn.toLowerCase().includes(q) ||
        (p.titleAr && p.titleAr.toLowerCase().includes(q)) ||
        p.category.toLowerCase().includes(q) ||
        p.descEn.toLowerCase().includes(q)
    );
  }

  if (sort === 'price-asc') list.sort((a, b) => a.price - b.price);
  else if (sort === 'price-desc') list.sort((a, b) => b.price - a.price);
  else if (sort === 'bestselling') list.sort((a, b) => (b.bestSellerScore || 0) - (a.bestSellerScore || 0));
  else list.sort((a, b) => Number(b.isNew) - Number(a.isNew));

  return list;
}

function buildFilterControlsHTML() {
  const allSizes = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
  const uniqueColors = [];
  state.products.forEach((p) => {
    (p.colors || []).forEach((c) => {
      if (!uniqueColors.some((u) => u.hex.toLowerCase() === c.hex.toLowerCase())) {
        uniqueColors.push(c);
      }
    });
  });

  return `
    <div class="filter-group">
      <h4>${t('filter_size')}</h4>
      <div class="size-filter-grid">
        ${allSizes
          .map(
            (sz) => `
          <button type="button" class="size-chip ${state.filters.sizes.includes(sz) ? 'active' : ''}" data-filter-size="${sz}">
            ${sz}
          </button>`
          )
          .join('')}
      </div>
    </div>
    <div class="filter-group">
      <h4>${t('filter_color')}</h4>
      <div class="color-filter-list">
        ${uniqueColors
          .map(
            (c) => `
          <button type="button"
            class="color-filter-btn ${state.filters.colorHex === c.hex ? 'active' : ''}"
            style="background:${c.hex}"
            title="${state.lang === 'ar' ? c.nameAr : c.nameEn}"
            data-filter-color="${c.hex}">
          </button>`
          )
          .join('')}
      </div>
    </div>
    <div class="filter-group">
      <h4>${t('filter_price')}</h4>
      <div class="price-range-wrap">
        <input type="range" min="500" max="6000" step="100" value="${state.filters.maxPrice}" data-filter-price />
        <div class="price-range-labels">
          <span>500 ${t('currency')}</span>
          <strong>${formatPrice(state.filters.maxPrice)}</strong>
        </div>
      </div>
    </div>
    <button type="button" class="btn btn-outline btn-sm btn-block" id="sidebar-reset-btn">${t('reset_filters')}</button>
  `;
}

function renderShopView() {
  const pills = [
    { id: 'all', label: t('cat_all') },
    { id: 'New Arrivals', label: t('cat_new') },
    { id: 'Men', label: t('cat_men') },
    { id: 'Women', label: t('cat_women') },
    { id: 'Kids', label: t('cat_kids') },
    { id: 'Accessories', label: t('cat_accessories') }
  ];

  const pillContainer = $('#shop-category-pills');
  if (pillContainer) {
    pillContainer.innerHTML = pills
      .map(
        (p) =>
          `<button class="cat-pill ${state.filters.category === p.id ? 'active' : ''}" data-shop-cat="${p.id}">${p.label}</button>`
      )
      .join('');
  }

  const activeCatObj = pills.find((p) => p.id === state.filters.category);
  const titleEl = $('#shop-page-title');
  if (titleEl) {
    titleEl.textContent = state.filters.search
      ? `"${state.filters.search}"`
      : activeCatObj
      ? activeCatObj.label
      : t('all_products');
  }

  const sortSelect = $('#sort-select');
  if (sortSelect) sortSelect.value = state.filters.sort;

  const sidebar = $('#desktop-filter-sidebar');
  if (sidebar) sidebar.innerHTML = buildFilterControlsHTML();

  const mobileBody = $('#mobile-filter-body');
  if (mobileBody) mobileBody.innerHTML = buildFilterControlsHTML();

  const results = getFilteredProducts();
  const countEl = $('#shop-result-count');
  if (countEl) {
    countEl.textContent = state.lang === 'ar' ? `${results.length} قطعة` : `${results.length} pieces`;
  }

  const grid = $('#shop-products-grid');
  const empty = $('#shop-empty-state');
  if (results.length === 0) {
    grid.innerHTML = '';
    empty.classList.remove('hidden');
  } else {
    empty.classList.add('hidden');
    grid.innerHTML = results.map(createProductCardHTML).join('');
  }
}

// ==================== 3. PRODUCT DETAIL PAGE (PDP) ====================
function renderPdpView() {
  const prod = state.products.find((p) => p.id === state.pdpProductId) || state.products[0];
  if (!prod) return;
  state.pdpProductId = prod.id;
  if (!state.pdpSelectedSize || !(prod.sizes || []).includes(state.pdpSelectedSize)) {
    state.pdpSelectedSize = prod.sizes?.[0] || 'M';
  }
  const activeColor = (prod.colors || [])[state.pdpSelectedColorIdx] || prod.colors?.[0];

  const stockClass = prod.stock <= 0 ? 'out' : prod.stock <= 8 ? 'low' : '';
  const stockText = prod.stock <= 0 ? t('out_of_stock') : prod.stock <= 8 ? `${t('low_stock')} (${prod.stock})` : t('in_stock');

  const imgs = prod.images?.length ? prod.images : [''];
  const container = $('#pdp-content');
  container.innerHTML = `
    <div class="pdp-breadcrumb">
      <a href="#home" data-route="home">${t('nav_home')}</a>
      <span>/</span>
      <a href="#shop/${prod.category}" data-route="shop" data-cat="${prod.category}">${translateCategory(prod.category)}</a>
      <span>/</span>
      <span>${pTitle(prod)}</span>
    </div>
    <div class="pdp-grid">
      <div class="pdp-gallery">
        <div class="pdp-thumbs">
          ${imgs
            .map(
              (src, idx) => `
            <button class="pdp-thumb ${idx === 0 ? 'active' : ''}" data-pdp-thumb="${idx}">
              <img src="${src}" alt="${pTitle(prod)} ${idx + 1}" />
            </button>`
            )
            .join('')}
        </div>
        <div>
          <div class="pdp-main-stage">
            <div class="pdp-swipe-track" id="pdp-swipe-track">
              ${imgs
                .map(
                  (src, idx) => `
                <div class="pdp-slide" data-zoom-src="${src}">
                  <img src="${src}" alt="${pTitle(prod)} ${idx + 1}" />
                </div>`
                )
                .join('')}
            </div>
            <span class="pdp-zoom-hint"><i data-lucide="zoom-in" style="width:14px;height:14px"></i> Zoom</span>
          </div>
          <div class="pdp-swipe-dots" id="pdp-swipe-dots">
            ${imgs.map((_, i) => `<span class="pdp-swipe-dot ${i === 0 ? 'active' : ''}"></span>`).join('')}
          </div>
        </div>
      </div>

      <div class="pdp-details">
        <span class="pdp-category-tag">${translateCategory(prod.category)}</span>
        <h1 class="pdp-title">${pTitle(prod)}</h1>
        <div class="pdp-price-wrap">
          <span>${formatPrice(prod.price)}</span>
          ${prod.comparePrice ? `<span class="price-compare">${formatPrice(prod.comparePrice)}</span>` : ''}
        </div>
        <div class="stock-pill ${stockClass}">
          <span>●</span>
          <span>${stockText}</span>
        </div>

        ${
          prod.colors?.length
            ? `
          <div class="pdp-option-block">
            <div class="pdp-option-head">
              <span>${t('color')}: <strong>${state.lang === 'ar' ? activeColor.nameAr : activeColor.nameEn}</strong></span>
            </div>
            <div class="pdp-colors">
              ${prod.colors
                .map(
                  (c, idx) => `
                <button class="pdp-color-btn ${idx === state.pdpSelectedColorIdx ? 'active' : ''}"
                  style="background:${c.hex}"
                  data-pdp-color="${idx}"
                  aria-label="${c.nameEn}">
                </button>`
                )
                .join('')}
            </div>
          </div>`
            : ''
        }

        <div class="pdp-option-block">
          <div class="pdp-option-head">
            <span>${t('size')}: <strong>${state.pdpSelectedSize}</strong></span>
            <button type="button" class="text-link" id="pdp-size-guide-btn">${t('size_guide')}</button>
          </div>
          <div class="pdp-sizes">
            ${(prod.sizes || ['M'])
              .map(
                (sz) => `
              <button type="button" class="pdp-size-btn ${state.pdpSelectedSize === sz ? 'active' : ''}" data-pdp-size="${sz}">
                ${sz}
              </button>`
              )
              .join('')}
          </div>
        </div>

        <div class="pdp-cta-group">
          <button type="button" class="btn btn-accent btn-lg" style="flex:1" id="pdp-add-btn" ${prod.stock <= 0 ? 'disabled' : ''}>
            ${prod.stock <= 0 ? t('out_of_stock') : t('add_to_cart')}
          </button>
          <button type="button" class="btn btn-outline" data-toggle-wish="${prod.id}" aria-label="Save to wishlist">
            <i data-lucide="heart"></i>
          </button>
        </div>

        <p class="pdp-description">${pDesc(prod)}</p>

        <div class="pdp-specs">
          <div class="pdp-spec-item">
            <strong>${t('fabric_care')}</strong>
            <span>${pFabric(prod)}</span>
          </div>
          <div class="pdp-spec-item">
            <strong>${t('shipping_returns')}</strong>
            <span>${t('shipping_returns_desc')}</span>
          </div>
        </div>
      </div>
    </div>
  `;

  // Mobile sticky bar
  $('#pdp-sticky-title').textContent = pTitle(prod);
  $('#pdp-sticky-price').textContent = formatPrice(prod.price);
  $('#pdp-sticky-add-btn').disabled = prod.stock <= 0;

  // Bind swipe dot tracking
  const track = $('#pdp-swipe-track');
  if (track) {
    track.addEventListener('scroll', () => {
      const idx = Math.round(track.scrollLeft / (track.clientWidth || 1));
      $$('.pdp-swipe-dot').forEach((d, i) => d.classList.toggle('active', i === idx));
      $$('.pdp-thumb').forEach((th, i) => th.classList.toggle('active', i === idx));
    });
  }

  // Related products
  const related = state.products.filter((p) => p.id !== prod.id).slice(0, 4);
  $('#pdp-related-grid').innerHTML = related.map(createProductCardHTML).join('');
}

// ==================== CART & DRAWER ====================
function addToCart(productId, size, colorIdx = 0) {
  const prod = state.products.find((p) => p.id === productId);
  if (!prod || prod.stock <= 0) return;

  const chosenSize = size || prod.sizes?.[0] || 'M';
  const colorObj = (prod.colors || [])[colorIdx] || prod.colors?.[0] || { nameEn: 'Default', nameAr: 'افتراضي', hex: '#121212' };

  const existing = state.cart.find(
    (item) => item.productId === productId && item.size === chosenSize && item.colorHex === colorObj.hex
  );
  if (existing) existing.qty += 1;
  else {
    state.cart.push({
      productId,
      size: chosenSize,
      colorHex: colorObj.hex,
      colorNameEn: colorObj.nameEn,
      colorNameAr: colorObj.nameAr,
      qty: 1
    });
  }
  saveCart();
  renderCartDrawer();
  openCartDrawer();
  showToast(state.lang === 'ar' ? `تمت إضافة ${pTitle(prod)} إلى الحقيبة` : `Added ${pTitle(prod)} to your bag`);
}

function renderCartDrawer() {
  const listEl = $('#cart-items-list');
  const footerEl = $('#cart-drawer-footer');
  const shipText = $('#free-shipping-text');
  const shipFill = $('#free-shipping-fill');
  const subtotalEl = $('#cart-subtotal');

  let subtotal = 0;
  const rows = state.cart
    .map((item, idx) => {
      const prod = state.products.find((p) => p.id === item.productId);
      if (!prod) return '';
      subtotal += prod.price * item.qty;
      const colorName = state.lang === 'ar' ? item.colorNameAr : item.colorNameEn;
      return `
        <div class="cart-item">
          <img src="${prod.images?.[0]}" alt="${pTitle(prod)}" />
          <div class="cart-item-info">
            <div>
              <div class="cart-item-top">
                <strong>${pTitle(prod)}</strong>
                <button class="text-link" style="font-size:11px" data-cart-remove="${idx}">${t('remove')}</button>
              </div>
              <div class="cart-item-variant">${colorName} / ${item.size}</div>
            </div>
            <div class="cart-item-bottom">
              <div class="qty-control">
                <button data-cart-dec="${idx}" aria-label="Decrease">−</button>
                <span>${item.qty}</span>
                <button data-cart-inc="${idx}" aria-label="Increase">+</button>
              </div>
              <strong>${formatPrice(prod.price * item.qty)}</strong>
            </div>
          </div>
        </div>
      `;
    })
    .join('');

  if (!state.cart.length) {
    listEl.innerHTML = `<div class="empty-state" style="border:none;padding:48px 10px"><p>${t('empty_bag')}</p></div>`;
    footerEl.classList.add('hidden');
  } else {
    listEl.innerHTML = rows;
    footerEl.classList.remove('hidden');
  }

  subtotalEl.textContent = formatPrice(subtotal);

  const pct = Math.min(100, Math.round((subtotal / FREE_SHIPPING_THRESHOLD) * 100));
  shipFill.style.width = `${pct}%`;
  const remaining = Math.max(0, FREE_SHIPPING_THRESHOLD - subtotal);
  if (remaining === 0 && subtotal > 0) {
    shipText.innerHTML =
      state.lang === 'ar'
        ? '<strong>تهانينا!</strong> حصلت على شحن سريع مجاني.'
        : '<strong>Unlocked!</strong> You qualify for complimentary express shipping.';
  } else {
    shipText.textContent =
      state.lang === 'ar'
        ? `أضف ${formatPrice(remaining)} للحصول على شحن سريع مجاني`
        : `Add ${formatPrice(remaining)} more for complimentary express shipping`;
  }
}

function openCartDrawer() {
  $('#cart-backdrop').classList.remove('hidden');
  const drawer = $('#cart-drawer');
  drawer.classList.add('open');
  drawer.setAttribute('aria-hidden', 'false');
}
function closeCartDrawer() {
  $('#cart-backdrop').classList.add('hidden');
  const drawer = $('#cart-drawer');
  drawer.classList.remove('open');
  drawer.setAttribute('aria-hidden', 'true');
}

// ==================== 4. CHECKOUT VIEW ====================
function renderCheckoutView() {
  const layout = $('#checkout-layout');
  const successBox = $('#order-success-box');
  successBox.classList.add('hidden');
  layout.classList.remove('hidden');

  if (state.currentUser) {
    if (!$('#chk-name').value) $('#chk-name').value = state.currentUser.name || '';
    if (!$('#chk-phone').value) $('#chk-phone').value = state.currentUser.phone || '';
    if (!$('#chk-address').value) $('#chk-address').value = state.currentUser.address || '';
    if (!$('#chk-city').value) $('#chk-city').value = state.currentUser.city || '';
  }

  const summary = $('#checkout-summary');
  let subtotal = 0;
  const itemLines = state.cart
    .map((item) => {
      const prod = state.products.find((p) => p.id === item.productId);
      if (!prod) return '';
      subtotal += prod.price * item.qty;
      return `
        <div class="summary-line">
          <span>${pTitle(prod)} (${item.size} × ${item.qty})</span>
          <strong>${formatPrice(prod.price * item.qty)}</strong>
        </div>
      `;
    })
    .join('');

  const discountAmt = Math.round(subtotal * state.promoDiscount);
  const afterDiscount = subtotal - discountAmt;
  const shipping = afterDiscount >= FREE_SHIPPING_THRESHOLD || subtotal === 0 ? 0 : SHIPPING_FEE;
  const total = afterDiscount + shipping;

  summary.innerHTML = `
    <h2 class="form-section-title">${state.lang === 'ar' ? 'ملخص الطلب' : 'Order Summary'}</h2>
    ${itemLines || `<p style="color:var(--text-muted)">${t('empty_bag')}</p>`}
    <hr style="border:none;border-top:1px solid var(--border);margin:14px 0" />
    <div class="summary-line">
      <span>${t('subtotal')}</span>
      <span>${formatPrice(subtotal)}</span>
    </div>
    ${
      discountAmt > 0
        ? `<div class="summary-line" style="color:var(--success)">
            <span>${state.lang === 'ar' ? 'خصم VELORA15' : 'Promo (VELORA15)'}</span>
            <span>-${formatPrice(discountAmt)}</span>
          </div>`
        : ''
    }
    <div class="summary-line">
      <span>${state.lang === 'ar' ? 'الشحن السريع' : 'Express Shipping'}</span>
      <span>${shipping === 0 ? (state.lang === 'ar' ? 'مجاني' : 'FREE') : formatPrice(shipping)}</span>
    </div>
    <div class="summary-line total">
      <span>${state.lang === 'ar' ? 'الإجمالي' : 'Total'}</span>
      <span>${formatPrice(total)}</span>
    </div>
  `;
}

// ==================== 5. CUSTOMER AUTH & PROFILE VIEW ====================
async function renderProfileView() {
  const container = $('#profile-container');
  const user = state.currentUser;

  if (!user) {
    container.innerHTML = `
      <div class="auth-wrapper card">
        <span class="section-kicker" style="text-align:center">${state.lang === 'ar' ? 'بوابة عملاء فيلورا' : 'VELORA CLIENT PORTAL'}</span>
        <h1 class="section-title" style="text-align:center;margin-bottom:8px">
          ${state.lang === 'ar' ? 'تسجيل العملاء والدخول' : 'Customer Sign In & Register'}
        </h1>
        <p style="text-align:center;color:var(--text-muted);font-size:13px;margin-bottom:20px">
          ${state.lang === 'ar'
            ? `سجّل حسابك برقم الموبايل لمتابعة طلباتك. رقم المتحكم الوحيد: ${ADMIN_PHONE}`
            : `Register with your phone number to track orders. Sole controller: ${ADMIN_PHONE}`}
        </p>

        <div class="auth-tabs">
          <button class="auth-tab active" data-auth-tab="login">${state.lang === 'ar' ? 'تسجيل الدخول' : 'Sign In'}</button>
          <button class="auth-tab" data-auth-tab="register">${state.lang === 'ar' ? 'عميل جديد' : 'Register Customer'}</button>
        </div>

        <form id="login-form">
          <div class="form-group" style="margin-bottom:14px">
            <label>${t('phone_number')}</label>
            <input type="tel" id="login-phone" required placeholder="01010469836" />
          </div>
          <div class="form-group" style="margin-bottom:18px">
            <label>${state.lang === 'ar' ? 'كلمة المرور' : 'Password'}</label>
            <input type="password" id="login-password" required minlength="6" placeholder="••••••" />
          </div>
          <button type="submit" class="btn btn-dark btn-lg btn-block">
            ${state.lang === 'ar' ? 'دخول' : 'Sign In'}
          </button>
        </form>

        <form id="register-form" class="hidden">
          <div class="form-group" style="margin-bottom:12px">
            <label>${t('full_name')}</label>
            <input type="text" id="reg-name" required placeholder="${state.lang === 'ar' ? 'الاسم ثلاثي' : 'Full Name'}" />
          </div>
          <div class="form-group" style="margin-bottom:12px">
            <label>${t('phone_number')}</label>
            <input type="tel" id="reg-phone" required placeholder="010xxxxxxxx" />
          </div>
          <div class="form-grid" style="margin-bottom:12px">
            <div class="form-group">
              <label>${t('city')}</label>
              <input type="text" id="reg-city" required placeholder="${state.lang === 'ar' ? 'القاهرة' : 'Cairo'}" />
            </div>
            <div class="form-group">
              <label>${state.lang === 'ar' ? 'كلمة المرور (6+ أحرف)' : 'Password (6+ chars)'}</label>
              <input type="password" id="reg-password" required minlength="6" placeholder="••••••" />
            </div>
          </div>
          <div class="form-group" style="margin-bottom:18px">
            <label>${t('street_address')}</label>
            <input type="text" id="reg-address" placeholder="${state.lang === 'ar' ? 'العنوان بالتفصيل' : 'Street & Building'}" />
          </div>
          <button type="submit" class="btn btn-accent btn-lg btn-block">
            ${state.lang === 'ar' ? 'إنشاء حساب عميل' : 'Create Customer Account'}
          </button>
        </form>
      </div>
    `;
    return;
  }

  const isAdmin = isSoleAdminPhone(user.phone);
  const orders = await fetchUserOrders(user);
  const wishedProducts = state.products.filter((p) => state.wishlist.includes(p.id));

  container.innerHTML = `
    <div class="profile-header-card card">
      <div>
        <span class="role-badge ${isAdmin ? 'admin' : ''}">
          ${isAdmin
            ? state.lang === 'ar' ? 'المتحكم الوحيد بالمتجر (01010469836)' : 'Sole Store Controller (01010469836)'
            : state.lang === 'ar' ? 'عميل مسجل' : 'Registered Customer'}
        </span>
        <h1 class="section-title" style="margin-top:8px">${user.name || user.phone}</h1>
        <p style="color:var(--text-muted);font-size:14px">${user.phone} ${user.city ? '• ' + user.city : ''}</p>
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        ${
          isAdmin
            ? `<button class="btn btn-accent" data-route="admin">
                <i data-lucide="shield-check" style="width:16px;height:16px"></i>
                ${t('nav_admin')}
              </button>`
            : ''
        }
        <button class="btn btn-outline" id="logout-btn">${state.lang === 'ar' ? 'تسجيل الخروج' : 'Sign Out'}</button>
      </div>
    </div>

    <div class="profile-grid">
      <div class="card">
        <h2 class="form-section-title">${state.lang === 'ar' ? 'طلباتي السابقة' : 'My Orders'} (${orders.length})</h2>
        ${
          orders.length
            ? orders
                .map(
                  (o) => `
              <div class="order-row">
                <div class="order-row-head">
                  <span>#${o.id}</span>
                  <span class="status-chip">${o.status}</span>
                </div>
                <div style="font-size:13px;color:var(--text-muted)">
                  ${new Date(o.createdAt).toLocaleDateString()} • ${(o.items || []).length} ${state.lang === 'ar' ? 'قطع' : 'items'}
                </div>
                <div style="font-weight:700;margin-top:4px">${formatPrice(o.total)}</div>
              </div>`
                )
                .join('')
            : `<p style="color:var(--text-muted)">${state.lang === 'ar' ? 'لا توجد طلبات حتى الآن.' : 'No orders placed yet.'}</p>`
        }
      </div>

      <div class="card">
        <h2 class="form-section-title">${state.lang === 'ar' ? 'المفضلة' : 'Saved Wishlist'} (${wishedProducts.length})</h2>
        ${
          wishedProducts.length
            ? `<div class="product-grid" style="grid-template-columns:repeat(2,1fr);gap:14px">
                ${wishedProducts.map(createProductCardHTML).join('')}
              </div>`
            : `<p style="color:var(--text-muted)">${state.lang === 'ar' ? 'لم تقم بحفظ قطع في المفضلة بعد.' : 'Your wishlist is empty.'}</p>`
        }
      </div>
    </div>
  `;
  refreshIcons();
}

// ==================== 6. SOLE ADMIN CONTROLLER VIEW (01010469836) ====================
async function renderAdminView() {
  const container = $('#admin-container');
  if (!isSoleAdminPhone(state.currentUser?.phone)) {
    container.innerHTML = `<div class="card"><h2>Access Denied — Sole Controller: ${ADMIN_PHONE}</h2></div>`;
    return;
  }

  container.innerHTML = `<div class="card" style="text-align:center;padding:48px">${state.lang === 'ar' ? 'جاري تحميل لوحة التحكم...' : 'Loading Store Controller Panel...'}</div>`;

  const [orders, customers] = await Promise.all([
    fetchAllOrdersAdmin(state.currentUser),
    fetchAllCustomersAdmin(state.currentUser)
  ]);

  const totalRevenue = orders.reduce((s, o) => s + Number(o.total || 0), 0);

  container.innerHTML = `
    <div class="profile-header-card">
      <div>
        <span class="role-badge admin">${state.lang === 'ar' ? 'صلاحية حصرية: 01010469836' : 'SOLE CONTROLLER: 01010469836'}</span>
        <h1 class="section-title" style="margin-top:8px">${t('nav_admin')}</h1>
        <p style="color:var(--text-muted);font-size:13px">
          Firebase Project: <strong>velora-bc66e</strong> • Mode: <strong>${firebaseStatus.mode}</strong>
        </p>
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap">
        <button class="btn btn-outline btn-sm" id="seed-firebase-btn">
          ${state.lang === 'ar' ? 'مزامنة الكتالوج إلى Firebase' : 'Sync Catalog to Firebase'}
        </button>
        <button class="btn btn-dark btn-sm" data-route="profile">${t('nav_profile')}</button>
      </div>
    </div>

    <div class="admin-kpi-grid">
      <div class="kpi-card">
        <span>${state.lang === 'ar' ? 'إجمالي المبيعات' : 'Total Revenue'}</span>
        <strong>${formatPrice(totalRevenue)}</strong>
      </div>
      <div class="kpi-card">
        <span>${state.lang === 'ar' ? 'الطلبات' : 'Total Orders'}</span>
        <strong>${orders.length}</strong>
      </div>
      <div class="kpi-card">
        <span>${state.lang === 'ar' ? 'العملاء المسجلين' : 'Registered Customers'}</span>
        <strong>${customers.length}</strong>
      </div>
      <div class="kpi-card">
        <span>${state.lang === 'ar' ? 'المنتجات' : 'Catalog Products'}</span>
        <strong>${state.products.length}</strong>
      </div>
    </div>

    <div class="admin-tabs">
      <button class="cat-pill ${state.adminTab === 'products' ? 'active' : ''}" data-admin-tab="products">
        ${state.lang === 'ar' ? 'إدارة المنتجات' : 'Products Manager'}
      </button>
      <button class="cat-pill ${state.adminTab === 'orders' ? 'active' : ''}" data-admin-tab="orders">
        ${state.lang === 'ar' ? 'إدارة الطلبات' : 'Orders Manager'}
      </button>
      <button class="cat-pill ${state.adminTab === 'customers' ? 'active' : ''}" data-admin-tab="customers">
        ${state.lang === 'ar' ? 'سجل العملاء' : 'Registered Customers'}
      </button>
    </div>

    <div id="admin-tab-body"></div>
  `;

  const body = $('#admin-tab-body');

  if (state.adminTab === 'products') {
    body.innerHTML = `
      <div class="card" style="margin-bottom:24px">
        <h3 class="form-section-title">${state.lang === 'ar' ? 'إضافة منتج جديد' : 'Add New Product'}</h3>
        <form id="admin-add-product-form" class="form-grid">
          <div class="form-group">
            <label>Title (EN)</label>
            <input type="text" id="adm-title-en" required placeholder="Velora Studio Jacket" />
          </div>
          <div class="form-group">
            <label>اسم المنتج (AR)</label>
            <input type="text" id="adm-title-ar" required placeholder="جاكيت فيلورا ستوديو" />
          </div>
          <div class="form-group">
            <label>Category</label>
            <select id="adm-category">
              <option value="New Arrivals">New Arrivals</option>
              <option value="Men">Men</option>
              <option value="Women">Women</option>
              <option value="Kids">Kids</option>
              <option value="Accessories">Accessories</option>
            </select>
          </div>
          <div class="form-group">
            <label>Price (EGP)</label>
            <input type="number" id="adm-price" required min="100" value="1950" />
          </div>
          <div class="form-group">
            <label>Stock</label>
            <input type="number" id="adm-stock" required min="0" value="15" />
          </div>
          <div class="form-group">
            <label>Image URL</label>
            <input type="url" id="adm-image" required value="https://images.unsplash.com/photo-1551028719-00167b16eac5?auto=format&fit=crop&w=900&q=85" />
          </div>
          <div class="form-group full-width">
            <button type="submit" class="btn btn-accent">${state.lang === 'ar' ? 'نشر المنتج' : 'Publish Product'}</button>
          </div>
        </form>
      </div>

      <div class="card table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>Product</th>
              <th>Category</th>
              <th>Price</th>
              <th>Stock</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            ${state.products
              .map(
                (p) => `
              <tr>
                <td><strong>${pTitle(p)}</strong></td>
                <td>${p.category}</td>
                <td>${formatPrice(p.price)}</td>
                <td>${p.stock}</td>
                <td>
                  <button class="btn btn-outline btn-sm" data-admin-del-prod="${p.id}" style="color:var(--danger)">
                    ${state.lang === 'ar' ? 'حذف' : 'Delete'}
                  </button>
                </td>
              </tr>`
              )
              .join('')}
          </tbody>
        </table>
      </div>
    `;
  } else if (state.adminTab === 'orders') {
    const statuses = ['Pending', 'Processing', 'Shipped', 'Delivered', 'Cancelled'];
    body.innerHTML = `
      <div class="card table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>Order ID</th>
              <th>Customer</th>
              <th>Phone</th>
              <th>Total</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            ${
              orders.length
                ? orders
                    .map(
                      (o) => `
                  <tr>
                    <td><strong>#${o.id}</strong></td>
                    <td>${o.customer?.name || 'Guest'}</td>
                    <td>${o.customer?.phone || '-'}</td>
                    <td>${formatPrice(o.total)}</td>
                    <td>
                      <select class="select-input" data-admin-order-status="${o.id}" data-firestore-id="${o.firestoreId || ''}">
                        ${statuses.map((s) => `<option value="${s}" ${o.status === s ? 'selected' : ''}>${s}</option>`).join('')}
                      </select>
                    </td>
                  </tr>`
                    )
                    .join('')
                : `<tr><td colspan="5" style="text-align:center;color:var(--text-muted)">No orders yet.</td></tr>`
            }
          </tbody>
        </table>
      </div>
    `;
  } else {
    body.innerHTML = `
      <div class="card table-scroll">
        <table class="data-table">
          <thead>
            <tr>
              <th>${t('full_name')}</th>
              <th>${t('phone_number')}</th>
              <th>${t('city')}</th>
              <th>Role</th>
              <th>Joined</th>
            </tr>
          </thead>
          <tbody>
            ${
              customers.length
                ? customers
                    .map(
                      (c) => `
                  <tr>
                    <td><strong>${c.name || '-'}</strong></td>
                    <td>${c.phone}</td>
                    <td>${c.city || '-'}</td>
                    <td><span class="role-badge ${isSoleAdminPhone(c.phone) ? 'admin' : ''}">${isSoleAdminPhone(c.phone) ? 'Admin' : 'Customer'}</span></td>
                    <td>${c.createdAt ? new Date(c.createdAt).toLocaleDateString() : '-'}</td>
                  </tr>`
                    )
                    .join('')
                : `<tr><td colspan="5" style="text-align:center;color:var(--text-muted)">No registered customers yet.</td></tr>`
            }
          </tbody>
        </table>
      </div>
    `;
  }
}

// ==================== QUICK VIEW MODAL ====================
function openQuickView(productId) {
  const prod = state.products.find((p) => p.id === productId);
  if (!prod) return;

  let chosenSize = prod.sizes?.[0] || 'M';
  const body = $('#quick-view-body');
  body.innerHTML = `
    <img src="${prod.images?.[0]}" alt="${pTitle(prod)}" />
    <div>
      <span class="pdp-category-tag">${prod.category}</span>
      <h2 style="font-family:var(--font-display);font-size:24px;margin:8px 0">${pTitle(prod)}</h2>
      <div style="font-size:20px;font-weight:700;margin-bottom:14px">${formatPrice(prod.price)}</div>
      <p style="color:var(--text-muted);font-size:14px;margin-bottom:18px">${pDesc(prod)}</p>
      <div style="margin-bottom:18px">
        <strong style="font-size:12px;display:block;margin-bottom:8px">${t('size')}</strong>
        <div style="display:flex;flex-wrap:wrap;gap:8px" id="qv-sizes">
          ${(prod.sizes || ['M'])
            .map((sz, i) => `<button type="button" class="size-chip ${i === 0 ? 'active' : ''}" style="padding:8px 14px" data-qv-size="${sz}">${sz}</button>`)
            .join('')}
        </div>
      </div>
      <div style="display:flex;gap:10px">
        <button type="button" class="btn btn-accent" style="flex:1" id="qv-add-btn">${t('add_to_cart')}</button>
        <button type="button" class="btn btn-outline" id="qv-full-btn">${state.lang === 'ar' ? 'التفاصيل' : 'Full Details'}</button>
      </div>
    </div>
  `;

  $('#quick-view-modal').classList.remove('hidden');

  $$('[data-qv-size]', body).forEach((btn) => {
    btn.addEventListener('click', () => {
      chosenSize = btn.dataset.qvSize;
      $$('[data-qv-size]', body).forEach((b) => b.classList.toggle('active', b === btn));
    });
  });

  $('#qv-add-btn').onclick = () => {
    addToCart(prod.id, chosenSize, 0);
    $('#quick-view-modal').classList.add('hidden');
  };

  $('#qv-full-btn').onclick = () => {
    $('#quick-view-modal').classList.add('hidden');
    navigate('pdp', { productId: prod.id });
  };
}

// ==================== MOBILE NAV DRAWER ====================
function openMobileNav() {
  $('#mobile-nav-backdrop').classList.remove('hidden');
  const drawer = $('#mobile-nav-drawer');
  drawer.classList.add('open');
  drawer.setAttribute('aria-hidden', 'false');
}
function closeMobileNav() {
  $('#mobile-nav-backdrop').classList.add('hidden');
  const drawer = $('#mobile-nav-drawer');
  drawer.classList.remove('open');
  drawer.setAttribute('aria-hidden', 'true');
}

// ==================== GLOBAL EVENT DELEGATION ====================
function bindEvents() {
  // Language switch
  $('#lang-toggle-btn').addEventListener('click', () => {
    state.lang = state.lang === 'en' ? 'ar' : 'en';
    applyLanguage();
  });

  // Search toggle & live query
  const toggleSearch = () => {
    const drawer = $('#search-drawer');
    drawer.classList.toggle('hidden');
    if (!drawer.classList.contains('hidden')) $('#global-search-input').focus();
  };
  $('#desktop-search-btn')?.addEventListener('click', toggleSearch);
  $('#bottom-search-btn')?.addEventListener('click', toggleSearch);
  $('#close-search-btn')?.addEventListener('click', () => {
    $('#search-drawer').classList.add('hidden');
    state.filters.search = '';
    if (state.route === 'shop') renderShopView();
  });

  $('#global-search-input').addEventListener('input', (e) => {
    state.filters.search = e.target.value;
    if (state.route !== 'shop') navigate('shop', { cat: 'all' });
    else renderShopView();
  });

  // Cart Drawer
  $('#header-cart-btn').addEventListener('click', openCartDrawer);
  $('#bottom-cart-btn').addEventListener('click', openCartDrawer);
  $('#close-cart-btn').addEventListener('click', closeCartDrawer);
  $('#cart-backdrop').addEventListener('click', closeCartDrawer);
  $('#proceed-checkout-btn').addEventListener('click', () => {
    closeCartDrawer();
    navigate('checkout');
  });

  // Wishlist header shortcut -> Profile wishlist
  $('#header-wishlist-btn')?.addEventListener('click', () => navigate('profile'));

  // Mobile Menu
  $('#mobile-menu-btn').addEventListener('click', openMobileNav);
  $('#close-mobile-nav').addEventListener('click', closeMobileNav);
  $('#mobile-nav-backdrop').addEventListener('click', closeMobileNav);

  // Modals close
  $('#close-quick-view').addEventListener('click', () => $('#quick-view-modal').classList.add('hidden'));
  $('#quick-view-modal').addEventListener('click', (e) => {
    if (e.target.id === 'quick-view-modal') e.target.classList.add('hidden');
  });

  const openSizeGuide = (e) => {
    e?.preventDefault();
    $('#size-guide-modal').classList.remove('hidden');
  };
  $('#footer-size-guide-btn').addEventListener('click', openSizeGuide);
  $('#close-size-guide').addEventListener('click', () => $('#size-guide-modal').classList.add('hidden'));

  // Mobile filter bottom sheet
  $('#open-mobile-filter-btn')?.addEventListener('click', () => {
    $('#mobile-filter-modal').classList.remove('hidden');
  });
  $('#close-mobile-filter').addEventListener('click', () => $('#mobile-filter-modal').classList.add('hidden'));
  $('#mobile-apply-filters').addEventListener('click', () => $('#mobile-filter-modal').classList.add('hidden'));
  $('#mobile-reset-filters').addEventListener('click', resetFilters);
  $('#reset-filters-btn').addEventListener('click', resetFilters);

  // Zoom Lightbox
  $('#close-zoom-modal').addEventListener('click', () => $('#zoom-modal').classList.add('hidden'));
  $('#zoom-modal').addEventListener('click', (e) => {
    if (e.target.id === 'zoom-modal') e.target.classList.add('hidden');
  });

  // Sort select
  $('#sort-select').addEventListener('change', (e) => {
    state.filters.sort = e.target.value;
    renderShopView();
  });

  // Newsletter
  $('#newsletter-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = $('#newsletter-email').value.trim();
    if (!email) return;
    await subscribeNewsletterEmail(email);
    $('#newsletter-email').value = '';
    showToast(state.lang === 'ar' ? 'تم اشتراكك بنجاح في قائمة فيلورا!' : 'Welcome to the Velora Private List.');
  });

  // Promo code & Checkout Submit
  $('#apply-promo-btn').addEventListener('click', () => {
    const code = $('#chk-promo').value.trim().toUpperCase();
    if (code === 'VELORA15') {
      state.promoDiscount = 0.15;
      showToast(state.lang === 'ar' ? 'تم تطبيق خصم 15%!' : '15% discount applied!');
      renderCheckoutView();
    } else {
      state.promoDiscount = 0;
      showToast(state.lang === 'ar' ? 'كود الخصم غير صالح' : 'Invalid promo code');
    }
  });

  $('#checkout-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.cart.length) {
      showToast(t('empty_bag'));
      return;
    }

    const subtotal = state.cart.reduce((sum, item) => {
      const p = state.products.find((pr) => pr.id === item.productId);
      return sum + (p ? p.price * item.qty : 0);
    }, 0);
    const discountAmt = Math.round(subtotal * state.promoDiscount);
    const shipping = subtotal - discountAmt >= FREE_SHIPPING_THRESHOLD ? 0 : SHIPPING_FEE;
    const total = subtotal - discountAmt + shipping;

    const orderPayload = {
      userId: state.currentUser?.uid || 'guest',
      customer: {
        name: $('#chk-name').value.trim(),
        phone: normalizePhone($('#chk-phone').value),
        address: $('#chk-address').value.trim(),
        city: $('#chk-city').value.trim(),
        notes: $('#chk-notes').value.trim()
      },
      paymentMethod: $('input[name="payment"]:checked').value,
      items: state.cart.map((c) => {
        const p = state.products.find((pr) => pr.id === c.productId);
        return { ...c, title: p?.titleEn || c.productId, price: p?.price || 0 };
      }),
      subtotal,
      discount: discountAmt,
      shipping,
      total
    };

    const btn = $('#place-order-btn');
    btn.disabled = true;
    const created = await createOrderRecord(orderPayload);
    btn.disabled = false;

    state.cart = [];
    state.promoDiscount = 0;
    saveCart();
    renderCartDrawer();

    $('#checkout-layout').classList.add('hidden');
    $('#order-success-box').classList.remove('hidden');
    $('#order-success-message').textContent =
      state.lang === 'ar'
        ? `رقم الطلب #${created.id} — الإجمالي ${formatPrice(created.total)}. سيتواصل معك فريق التوصيل قريباً.`
        : `Order #${created.id} for ${formatPrice(created.total)} has been recorded. Our courier team will contact you shortly.`;
    refreshIcons();
  });

  // Document-wide Click Delegation
  document.addEventListener('click', async (e) => {
    // Route navigation
    const routeEl = e.target.closest('[data-route]');
    if (routeEl) {
      e.preventDefault();
      const megaParent = routeEl.closest('.has-mega');
      if (megaParent) {
        megaParent.classList.add('mega-dismissed');
        megaParent.addEventListener('mouseleave', () => megaParent.classList.remove('mega-dismissed'), { once: true });
      }
      navigate(routeEl.dataset.route, {
        cat: routeEl.dataset.cat,
        sort: routeEl.dataset.sort
      });
      return;
    }

    // Open PDP
    const pdpTrigger = e.target.closest('[data-open-pdp]');
    if (pdpTrigger && !e.target.closest('button')) {
      navigate('pdp', { productId: pdpTrigger.dataset.openPdp });
      return;
    }

    // Wishlist toggle
    const wishBtn = e.target.closest('[data-toggle-wish]');
    if (wishBtn) {
      e.stopPropagation();
      const id = wishBtn.dataset.toggleWish;
      if (state.wishlist.includes(id)) state.wishlist = state.wishlist.filter((w) => w !== id);
      else state.wishlist.push(id);
      saveWishlist();
      renderAllActiveViews();
      return;
    }

    // Quick View & Quick Add
    const qvBtn = e.target.closest('[data-quick-view]');
    if (qvBtn) {
      e.stopPropagation();
      openQuickView(qvBtn.dataset.quickView);
      return;
    }
    const qaBtn = e.target.closest('[data-quick-add]');
    if (qaBtn) {
      e.stopPropagation();
      addToCart(qaBtn.dataset.quickAdd);
      return;
    }

    // Shop Category Pill
    const catPill = e.target.closest('[data-shop-cat]');
    if (catPill) {
      state.filters.category = catPill.dataset.shopCat;
      state.filters.search = '';
      renderShopView();
      return;
    }

    // Filter Size
    const sizeChip = e.target.closest('[data-filter-size]');
    if (sizeChip) {
      const sz = sizeChip.dataset.filterSize;
      if (state.filters.sizes.includes(sz)) state.filters.sizes = state.filters.sizes.filter((s) => s !== sz);
      else state.filters.sizes.push(sz);
      renderShopView();
      return;
    }

    // Filter Color
    const colorChip = e.target.closest('[data-filter-color]');
    if (colorChip) {
      const hex = colorChip.dataset.filterColor;
      state.filters.colorHex = state.filters.colorHex === hex ? null : hex;
      renderShopView();
      return;
    }

    // Sidebar Reset
    if (e.target.id === 'sidebar-reset-btn') {
      resetFilters();
      return;
    }

    // PDP Interactions
    const pdpThumb = e.target.closest('[data-pdp-thumb]');
    if (pdpThumb) {
      const idx = Number(pdpThumb.dataset.pdpThumb);
      const track = $('#pdp-swipe-track');
      if (track) track.scrollTo({ left: idx * track.clientWidth, behavior: 'smooth' });
      return;
    }

    const zoomSlide = e.target.closest('[data-zoom-src]');
    if (zoomSlide) {
      $('#zoom-modal-img').src = zoomSlide.dataset.zoomSrc;
      $('#zoom-modal').classList.remove('hidden');
      return;
    }

    const pdpColor = e.target.closest('[data-pdp-color]');
    if (pdpColor) {
      state.pdpSelectedColorIdx = Number(pdpColor.dataset.pdpColor);
      renderPdpView();
      refreshIcons();
      return;
    }

    const pdpSize = e.target.closest('[data-pdp-size]');
    if (pdpSize) {
      state.pdpSelectedSize = pdpSize.dataset.pdpSize;
      renderPdpView();
      refreshIcons();
      return;
    }

    if (e.target.id === 'pdp-size-guide-btn') {
      openSizeGuide();
      return;
    }

    if (e.target.id === 'pdp-add-btn' || e.target.id === 'pdp-sticky-add-btn') {
      addToCart(state.pdpProductId, state.pdpSelectedSize, state.pdpSelectedColorIdx);
      return;
    }

    // Cart Drawer Quantity & Remove
    const inc = e.target.closest('[data-cart-inc]');
    if (inc) {
      state.cart[Number(inc.dataset.cartInc)].qty += 1;
      saveCart();
      renderCartDrawer();
      return;
    }
    const dec = e.target.closest('[data-cart-dec]');
    if (dec) {
      const i = Number(dec.dataset.cartDec);
      if (state.cart[i].qty > 1) state.cart[i].qty -= 1;
      else state.cart.splice(i, 1);
      saveCart();
      renderCartDrawer();
      return;
    }
    const rem = e.target.closest('[data-cart-remove]');
    if (rem) {
      state.cart.splice(Number(rem.dataset.cartRemove), 1);
      saveCart();
      renderCartDrawer();
      return;
    }

    // Auth Tabs
    const authTab = e.target.closest('[data-auth-tab]');
    if (authTab) {
      const mode = authTab.dataset.authTab;
      $$('.auth-tab').forEach((b) => b.classList.toggle('active', b === authTab));
      $('#login-form').classList.toggle('hidden', mode !== 'login');
      $('#register-form').classList.toggle('hidden', mode !== 'register');
      return;
    }

    if (e.target.id === 'logout-btn') {
      await logoutAccount();
      state.currentUser = null;
      showToast(state.lang === 'ar' ? 'تم تسجيل الخروج' : 'Signed out');
      navigate('profile');
      return;
    }

    // Admin Tabs & Actions
    const admTab = e.target.closest('[data-admin-tab]');
    if (admTab) {
      state.adminTab = admTab.dataset.adminTab;
      renderAdminView();
      return;
    }

    if (e.target.id === 'seed-firebase-btn') {
      const res = await seedInitialProductsToFirebase(state.products);
      showToast(res.ok ? 'Catalog synced to Firebase!' : `Sync error: ${res.error}`);
      return;
    }

    const delProd = e.target.closest('[data-admin-del-prod]');
    if (delProd) {
      const pid = delProd.dataset.adminDelProd;
      await deleteProductAdmin(pid, state.currentUser);
      state.products = state.products.filter((p) => p.id !== pid);
      showToast(state.lang === 'ar' ? 'تم حذف المنتج' : 'Product deleted');
      renderAdminView();
      return;
    }
  });

  // Dynamic input / submit listeners for Auth, Admin & Price Range
  document.addEventListener('input', (e) => {
    if (e.target.matches('[data-filter-price]')) {
      state.filters.maxPrice = Number(e.target.value);
      renderShopView();
    }
  });

  document.addEventListener('change', async (e) => {
    if (e.target.matches('[data-admin-order-status]')) {
      const orderId = e.target.dataset.adminOrderStatus;
      const firestoreId = e.target.dataset.firestoreId;
      await updateOrderStatusAdmin(orderId, firestoreId, e.target.value, state.currentUser);
      showToast(state.lang === 'ar' ? 'تم تحديث حالة الطلب' : 'Order status updated');
    }
  });

  document.addEventListener('submit', async (e) => {
    // Customer Login
    if (e.target.id === 'login-form') {
      e.preventDefault();
      try {
        const user = await loginCustomerAccount({
          phone: $('#login-phone').value,
          password: $('#login-password').value
        });
        state.currentUser = user;
        showToast(
          isSoleAdminPhone(user.phone)
            ? state.lang === 'ar' ? 'أهلاً بك أيها المتحكم الوحيد (01010469836)' : 'Welcome, Store Controller 01010469836'
            : state.lang === 'ar' ? `أهلاً بك ${user.name}` : `Welcome back, ${user.name}`
        );
        renderAllActiveViews();
      } catch (err) {
        const msg =
          err.message === 'ACCOUNT_NOT_FOUND_LOCAL'
            ? state.lang === 'ar'
              ? 'الرقم غير مسجل بعد أو كلمة المرور غير صحيحة. سجل حساب جديد أولاً.'
              : 'Account not registered yet or wrong password. Please register first.'
            : state.lang === 'ar'
            ? 'بيانات الدخول غير صحيحة أو الحساب غير مسجل'
            : `Sign-in failed: ${err.message}`;
        showToast(msg);
      }
      return;
    }

    // Customer Registration
    if (e.target.id === 'register-form') {
      e.preventDefault();
      try {
        const user = await registerCustomerAccount({
          name: $('#reg-name').value,
          phone: $('#reg-phone').value,
          city: $('#reg-city').value,
          address: $('#reg-address').value,
          password: $('#reg-password').value
        });
        state.currentUser = user;
        showToast(state.lang === 'ar' ? 'تم تسجيل حساب العميل بنجاح!' : 'Customer account created!');
        renderAllActiveViews();
      } catch (err) {
        const msgMap = {
          INVALID_PHONE: state.lang === 'ar' ? 'أدخل رقم موبايل مصري صحيح (11 رقم يبدأ بـ 01)' : 'Enter a valid 11-digit Egyptian phone (01xxxxxxxxx)',
          WEAK_PASSWORD: state.lang === 'ar' ? 'كلمة المرور يجب أن تكون 6 أحرف على الأقل' : 'Password must be at least 6 characters',
          PHONE_EXISTS: state.lang === 'ar' ? 'هذا الرقم مسجل بالفعل، قم بتسجيل الدخول' : 'This phone number is already registered'
        };
        showToast(msgMap[err.message] || err.message);
      }
      return;
    }

    // Admin Add Product
    if (e.target.id === 'admin-add-product-form') {
      e.preventDefault();
      const submitBtn = e.target.querySelector('button[type="submit"]');
      if (submitBtn) {
        if (submitBtn.disabled) return;
        submitBtn.disabled = true;
      }
      const newProd = {
        id: 'vlr-' + Date.now(),
        titleEn: $('#adm-title-en').value.trim(),
        titleAr: $('#adm-title-ar').value.trim(),
        category: $('#adm-category').value,
        audience: $('#adm-category').value,
        price: Number($('#adm-price').value),
        comparePrice: null,
        stock: Number($('#adm-stock').value),
        isNew: true,
        isTrending: true,
        bestSellerScore: 90,
        sizes: ['XS', 'S', 'M', 'L', 'XL'],
        colors: [{ nameEn: 'Obsidian', nameAr: 'أسود فاحم', hex: '#121212' }],
        images: [$('#adm-image').value.trim()],
        descEn: 'Limited Velora studio release.',
        descAr: 'إصدار حصري من ستوديو فيلورا.',
        fabricEn: '100% Premium Cotton',
        fabricAr: '100% قطن فاخر'
      };
      try {
        await saveProductAdmin(newProd, state.currentUser);
        if (!state.products.some((p) => p.id === newProd.id)) {
          state.products.unshift(newProd);
        }
        showToast(state.lang === 'ar' ? 'تمت إضافة المنتج بنجاح!' : 'Product published!');
        renderAdminView();
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    }
  });
}

function resetFilters() {
  state.filters = {
    category: 'all',
    sizes: [],
    colorHex: null,
    maxPrice: 6000,
    sort: 'newest',
    search: ''
  };
  renderShopView();
}

// ==================== INITIALIZATION ====================
async function init() {
  bindEvents();
  applyLanguage();

  // Register PWA Service Worker
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  // Subscribe to Firebase Auth changes
  subscribeAuth((user) => {
    state.currentUser = user;
    updateBadges();
    if (state.route === 'profile' || state.route === 'admin') {
      renderAllActiveViews();
    }
  });

  // Handle initial hash route immediately without waiting on network
  const hash = location.hash.replace('#', '');
  if (hash.startsWith('shop/')) {
    navigate('shop', { cat: decodeURIComponent(hash.split('/')[1] || 'all') });
  } else if (hash.startsWith('product/')) {
    navigate('pdp', { productId: hash.split('/')[1] });
  } else if (['home', 'shop', 'checkout', 'profile', 'admin'].includes(hash)) {
    navigate(hash);
  } else {
    renderAllActiveViews();
  }

  // Load products from Firebase Firestore in background (with 2.5s timeout fallback)
  fetchProductsFromStore().then((loadedProducts) => {
    if (loadedProducts?.length) {
      state.products = loadedProducts;
      renderAllActiveViews();
    }
  });
}

document.addEventListener('DOMContentLoaded', init);
