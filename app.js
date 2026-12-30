(function () {
  'use strict';

  const STORAGE_KEY = 'khanaqr_multi_v3';
  const STATS_KEY = 'khanaqr_stats_v3';
  const THEME_KEY = 'khanaqr_theme_v1';
  const PIN_SESSION_KEY = 'khanaqr_owner_pins_v1';

  // Public Supabase config (modern publishable key — safe for client browsers; protected by RLS & PIN RPCs)
  const SUPABASE_URL = 'https://lfvfqsidpaklqlikofpv.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_KQ8-pkSNPpzykOprMcX0aA_K7nZ10xB';

  let sbClient = null;
  let realtimeChannel = null;
  let cloudReady = false;
  let isSyncingCloud = false;
  let ownerOrders = [];
  let ownerCustomers = [];
  let ownerOrdersPollTimer = null;

  function fallbackImg(title, bg = '#3A2618') {
    const safe = String(title || 'Dish').replace(/[<>&'"]/g, '');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 400"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${bg}"/><stop offset="100%" stop-color="#1E1915"/></linearGradient></defs><rect width="600" height="400" fill="url(#g)"/><circle cx="300" cy="175" r="58" fill="rgba(255,255,255,0.12)"/><text x="300" y="190" text-anchor="middle" font-size="48" fill="#FAF6F0">🍽</text><text x="300" y="285" text-anchor="middle" font-family="Georgia,serif" font-size="26" fill="#FAF6F0">${safe}</text></svg>`;
    return 'data:image/svg+xml;utf8,' + encodeURIComponent(svg);
  }

  const FOOD_PHOTO_MAP = [
    { re: /paneer|cheese|malai|kadai|palak|shahi/i, url: 'https://images.unsplash.com/photo-1631452180519-c014fe946bc7?auto=format&fit=crop&w=800&q=80' },
    { re: /butter\s*chicken|chicken|mutton|tandoori|murgh|tikka|kebab|wings|lollipop|seekh|gosht|keema|fish|prawn|egg|meat|non[\s-]*veg/i, url: 'https://images.unsplash.com/photo-1588166524941-3bf61a9c41db?auto=format&fit=crop&w=800&q=80' },
    { re: /biryani|pulao|fried\s*rice|jeera\s*rice|rice/i, url: 'https://images.unsplash.com/photo-1589302168068-964664d93dc0?auto=format&fit=crop&w=800&q=80' },
    { re: /thali|dal|makhani|chole|rajma|sabzi|combo|dosa|idli|sambar/i, url: 'https://images.unsplash.com/photo-1585937421612-70a008356fbe?auto=format&fit=crop&w=800&q=80' },
    { re: /naan|roti|paratha|kulcha|garlic|curry|gravy/i, url: 'https://images.unsplash.com/photo-1565557623262-b51c2513a641?auto=format&fit=crop&w=800&q=80' },
    { re: /momo|dumpling|spring\s*roll|dimsum|manchurian/i, url: 'https://images.unsplash.com/photo-1541696432-82c6da8ce7bf?auto=format&fit=crop&w=800&q=80' },
    { re: /pizza|margherita|pepperoni|flatbread|calzone/i, url: 'https://images.unsplash.com/photo-1604068549290-dea0e4a305ca?auto=format&fit=crop&w=800&q=80' },
    { re: /burger|sandwich|wrap|roll|fries|shawarma|hot\s*dog|snack|samosa|kachori|puff|corn/i, url: 'https://images.unsplash.com/photo-1568901346375-23c9450c58cd?auto=format&fit=crop&w=800&q=80' },
    { re: /pasta|macaroni|spaghetti|alfredo|penne|lasagna/i, url: 'https://images.unsplash.com/photo-1621996346565-e3dbc646d9a9?auto=format&fit=crop&w=800&q=80' },
    { re: /noodle|chowmein|hakka|maggi|chinese|ramen|soup/i, url: 'https://images.unsplash.com/photo-1585032226651-759b368d7246?auto=format&fit=crop&w=800&q=80' },
    { re: /chai|tea|matcha|espresso|cappuccino|latte|hot\s*chocolate/i, url: 'https://images.unsplash.com/photo-1544787219-7f47ccb76574?auto=format&fit=crop&w=800&q=80' },
    { re: /coffee|shake|smoothie|juice|mojito|mocktail|drink|beverage|lassi|soda|cola|cooler|mint/i, url: 'https://images.unsplash.com/photo-1517701550927-30cf4ba1dba5?auto=format&fit=crop&w=800&q=80' },
    { re: /brownie|cake|pastry|dessert|sweet|ice\s*cream|gulab|jamun|halwa|cookie|waffle|muffin|donut/i, url: 'https://images.unsplash.com/photo-1606313564200-e75d5e30476c?auto=format&fit=crop&w=800&q=80' }
  ];

  function autoMatchFoodPhoto(name, category = '', veg = true) {
    const text = `${name || ''} ${category || ''}`;
    for (const rule of FOOD_PHOTO_MAP) {
      if (rule.re.test(text)) return rule.url;
    }
    return veg
      ? 'https://images.unsplash.com/photo-1585937421612-70a008356fbe?auto=format&fit=crop&w=800&q=80'
      : 'https://images.unsplash.com/photo-1588166524941-3bf61a9c41db?auto=format&fit=crop&w=800&q=80';
  }

  function makeSlug(str) {
    return String(str || 'restaurant')
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'store-' + Date.now();
  }

  const DEFAULT_APP_STATE = {
    activeStoreId: 'spice-courtyard',
    stores: [
      {
        id: 'spice-courtyard',
        isDemo: true,
        restaurant: {
          name: 'Spice Courtyard',
          slug: 'spice-courtyard',
          tagline: 'Slow-cooked North Indian classics, wood-fired favourites & crafted drinks — served fresh to your table or doorstep.',
          cuisine: 'North Indian · Tandoor · Family Dining',
          whatsapp: '919876543210',
          upiMobile: '9876543210',
          payeeName: 'Spice Courtyard',
          upiId: '9876543210@ybl',
          paymentQrImg: '',
          gmbRaw: '',
          reviewUrl: 'https://g.page/r/YOUR_GOOGLE_PLACE_ID/review',
          address: 'Block B, Connaught Place, New Delhi',
          hours: '11:30 AM – 11:30 PM',
          serviceMode: 'tables',
          isOpen: true,
          offerText: 'FLAT 10% OFF on Direct WhatsApp Orders above ₹300!',
          discountPct: 10,
          minOrder: 300,
          accent: '#C2410C',
          logoImg: '',
          heroImg: 'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=1400&q=80',
          agencyCredit: 'Powered by KhanaQR.in · 0% Commission'
        },
        menuCardPhotos: [],
        items: [
          {
            id: 'd1', name: 'Paneer Tikka Masala', category: 'Main Course', price: 320, veg: true, bestseller: true, inStock: true,
            desc: 'Smoky tandoor-roasted cottage cheese simmered in velvety tomato-cashew masala.',
            image: 'https://images.unsplash.com/photo-1631452180519-c014fe946bc7?auto=format&fit=crop&w=800&q=80'
          },
          {
            id: 'd2', name: 'Classic Butter Chicken', category: 'Main Course', price: 390, veg: false, bestseller: true, inStock: true,
            desc: 'Char-grilled chicken tikka folded into rich makhani gravy with fenugreek & butter.',
            image: 'https://images.unsplash.com/photo-1588166524941-3bf61a9c41db?auto=format&fit=crop&w=800&q=80'
          },
          {
            id: 'd3', name: 'Hyderabadi Chicken Dum Biryani', category: 'Biryani & Rice', price: 360, veg: false, bestseller: true, inStock: true,
            desc: 'Slow-steamed basmati rice layered with saffron, mint, fried onions & tender chicken. Served with raita.',
            image: 'https://images.unsplash.com/photo-1589302168068-964664d93dc0?auto=format&fit=crop&w=800&q=80'
          },
          {
            id: 'd4', name: 'Royal Veg Thali Combo', category: 'Main Course', price: 340, veg: true, bestseller: false, inStock: true,
            desc: 'Dal makhani, seasonal sabzi, jeera rice, 2 butter naan, raita & warm gulab jamun.',
            image: 'https://images.unsplash.com/photo-1585937421612-70a008356fbe?auto=format&fit=crop&w=800&q=80'
          },
          {
            id: 'd5', name: 'Spiced Curry & Garlic Naan', category: 'Starters', price: 260, veg: true, bestseller: false, inStock: true,
            desc: 'Chef-special aromatic spiced curry paired with blistered butter garlic naan.',
            image: 'https://images.unsplash.com/photo-1565557623262-b51c2513a641?auto=format&fit=crop&w=800&q=80'
          },
          {
            id: 'd6', name: 'Steamed Momos Platter', category: 'Starters', price: 190, veg: true, bestseller: true, inStock: true,
            desc: 'Delicate hand-folded dumplings served hot with fiery red garlic chutney & mayo.',
            image: 'https://images.unsplash.com/photo-1541696432-82c6da8ce7bf?auto=format&fit=crop&w=800&q=80'
          },
          {
            id: 'd7', name: 'Wood-Fired Margherita Pizza', category: 'Pizza & Café', price: 310, veg: true, bestseller: true, inStock: true,
            desc: 'Hand-stretched sourdough crust, San Marzano tomato sauce, fresh mozzarella & basil.',
            image: 'https://images.unsplash.com/photo-1604068549290-dea0e4a305ca?auto=format&fit=crop&w=800&q=80'
          },
          {
            id: 'd8', name: 'Classic Iced Cold Coffee', category: 'Beverages', price: 160, veg: true, bestseller: false, inStock: true,
            desc: 'Double espresso shaken creamy with chilled milk, ice & a drizzle of dark chocolate.',
            image: 'https://images.unsplash.com/photo-1517701550927-30cf4ba1dba5?auto=format&fit=crop&w=800&q=80'
          },
          {
            id: 'd9', name: 'Warm Chocolate Walnut Brownie', category: 'Desserts', price: 210, veg: true, bestseller: true, inStock: true,
            desc: 'Fudgy dark chocolate brownie baked to order with toasted walnuts & hot fudge sauce.',
            image: 'https://images.unsplash.com/photo-1606313564200-e75d5e30476c?auto=format&fit=crop&w=800&q=80'
          }
        ]
      },
      {
        id: 'cafe-aroma',
        isDemo: true,
        restaurant: {
          name: 'Café Aroma',
          slug: 'cafe-aroma',
          tagline: 'Freshly brewed espresso, sourdough pizzas & decadent desserts in a cozy corner café.',
          cuisine: 'Café · Coffee · Pizza · Bakery',
          whatsapp: '919811122233',
          upiMobile: '9811122233',
          payeeName: 'Cafe Aroma',
          upiId: '9811122233@okaxis',
          paymentQrImg: '',
          gmbRaw: '',
          reviewUrl: 'https://g.page/r/CAFE_AROMA_REVIEW/review',
          address: 'MI Road, C-Scheme, Jaipur',
          hours: '9:00 AM – 11:00 PM',
          serviceMode: 'notable',
          isOpen: true,
          offerText: 'FREE Cookie on Direct Orders above ₹250!',
          discountPct: 0,
          minOrder: 0,
          accent: '#0F766E',
          logoImg: '',
          heroImg: 'https://images.unsplash.com/photo-1517701550927-30cf4ba1dba5?auto=format&fit=crop&w=1400&q=80',
          agencyCredit: 'Powered by KhanaQR.in · 0% Commission'
        },
        menuCardPhotos: [],
        items: [
          {
            id: 'c1', name: 'Hazelnut Iced Cold Coffee', category: 'Coffee & Drinks', price: 185, veg: true, bestseller: true, inStock: true,
            desc: 'Velvety cold brew blended with roasted hazelnut syrup & chilled cream.',
            image: 'https://images.unsplash.com/photo-1517701550927-30cf4ba1dba5?auto=format&fit=crop&w=800&q=80'
          },
          {
            id: 'c2', name: 'Artisan Margherita Pizza', category: 'Wood-Fired Pizza', price: 295, veg: true, bestseller: true, inStock: true,
            desc: 'Blistered crust topped with fresh mozzarella, tangy tomato & sweet basil.',
            image: 'https://images.unsplash.com/photo-1604068549290-dea0e4a305ca?auto=format&fit=crop&w=800&q=80'
          },
          {
            id: 'c3', name: 'Crispy Veggie Momos', category: 'Quick Bites', price: 165, veg: true, bestseller: false, inStock: true,
            desc: 'Steamed or pan-tossed dumplings with spicy house-made garlic dip.',
            image: 'https://images.unsplash.com/photo-1541696432-82c6da8ce7bf?auto=format&fit=crop&w=800&q=80'
          },
          {
            id: 'c4', name: 'Double Fudge Brownie', category: 'Bakery & Desserts', price: 195, veg: true, bestseller: true, inStock: true,
            desc: 'Rich warm chocolate brownie topped with roasted walnuts & hot ganache.',
            image: 'https://images.unsplash.com/photo-1606313564200-e75d5e30476c?auto=format&fit=crop&w=800&q=80'
          }
        ]
      }
    ]
  };

  let appState = loadAppState();
  let allStats = loadStats();
  let cart = {};
  let activeCategory = 'All';
  let vegOnly = false;
  let bestsellerOnly = false;
  let menuSort = 'default';
  let menuLayout = 'grid';
  let searchQuery = '';
  let orderMode = 'dinein';
  let standeeTheme = 'luxury';
  let selectedStar = 0;
  let selectedIssues = new Set();
  let currentView = 'menu';
  let customerPhotoData = '';
  let customerPhotoName = '';
  let pendingNewStoreQrImg = '';
  let pendingNewStoreUpi = '';
  let pendingNewStorePayee = '';
  let isBakedStandalone = false;
  let ocrCandidates = [];
  let tesseractLoadPromise = null;

  /* ---------------- Theme Toggle ---------------- */
  function initTheme() {
    let saved = 'warm';
    try { saved = localStorage.getItem(THEME_KEY) || 'warm'; } catch (_) {}
    applyTheme(saved);
  }

  function applyTheme(mode) {
    const isDark = mode === 'dark';
    document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'warm');
    const btn = document.getElementById('themeToggleBtn');
    if (btn) btn.textContent = isDark ? '☀️' : '🌙';
    try { localStorage.setItem(THEME_KEY, isDark ? 'dark' : 'warm'); } catch (_) {}
  }

  /* ---------------- Owner PIN Session Helpers ---------------- */
  function loadUnlockedPins() {
    try {
      return JSON.parse(sessionStorage.getItem(PIN_SESSION_KEY) || '{}') || {};
    } catch (_) {
      return {};
    }
  }

  function getUnlockedPin(storeId) {
    const map = loadUnlockedPins();
    return map[storeId] || '';
  }

  function setUnlockedPin(storeId, pin) {
    const map = loadUnlockedPins();
    if (pin) map[storeId] = pin;
    else delete map[storeId];
    try { sessionStorage.setItem(PIN_SESSION_KEY, JSON.stringify(map)); } catch (_) {}
  }

  function isOwnerUnlocked() {
    if (isBakedStandalone) return true;
    return Boolean(getUnlockedPin(getActiveStore().id));
  }

  /* ---------------- Cloud Sync (Supabase + Realtime) ---------------- */
  function setCloudSyncUI(status, text) {
    const pill = document.getElementById('cloudSyncPill');
    const label = document.getElementById('cloudSyncText');
    if (pill && label) {
      pill.className = `sync-pill ${status}`;
      label.textContent = text;
    }
    const adminPill = document.getElementById('menuCloudStatusPill');
    const adminText = document.getElementById('menuCloudStatusText');
    if (adminPill && adminText) {
      const count = getActiveStore().items.length;
      if (status === 'live') {
        adminPill.className = 'status-pill ok';
        adminPill.textContent = '● Synced to Cloud';
        adminText.textContent = `${count} dish${count === 1 ? '' : 'es'} live on every customer QR scan.`;
      } else if (status === 'syncing') {
        adminPill.className = 'status-pill ok';
        adminPill.textContent = '↻ Syncing to QR…';
        adminText.textContent = 'Saving your changes to the live cloud…';
      } else {
        adminPill.className = 'status-pill warn';
        adminPill.textContent = '⚠ Offline / Cached';
        adminText.textContent = 'Changes cached locally — reconnect internet to sync live QR.';
      }
    }
    const bannerInfo = document.getElementById('standeeLiveInfo');
    if (bannerInfo) {
      const count = getActiveStore().items.length;
      bannerInfo.textContent = status === 'live'
        ? `${count} dish${count === 1 ? '' : 'es'} synced live · Scans always show latest menu`
        : status === 'syncing'
          ? 'Syncing updates to the live cloud…'
          : `${count} dish${count === 1 ? '' : 'es'} cached locally (offline mode)`;
    }
  }

  function waitForSupabaseSdk(timeoutMs = 5000) {
    if (isBakedStandalone) return Promise.resolve(null);
    if (window.supabase && typeof window.supabase.createClient === 'function') {
      return Promise.resolve(window.supabase);
    }
    return new Promise((resolve) => {
      const start = Date.now();
      const timer = setInterval(() => {
        if (window.supabase && typeof window.supabase.createClient === 'function') {
          clearInterval(timer);
          resolve(window.supabase);
        } else if (Date.now() - start > timeoutMs) {
          clearInterval(timer);
          resolve(null);
        }
      }, 60);
    });
  }

  function mapDbRowToStore(row) {
    return {
      id: row.id,
      isDemo: Boolean(row.is_demo),
      restaurant: Object.assign({}, row.restaurant || {}, { slug: row.slug || row.id }),
      items: Array.isArray(row.items) ? row.items : [],
      menuCardPhotos: Array.isArray(row.menu_card_photos) ? row.menu_card_photos : [],
      updatedAt: row.updated_at || ''
    };
  }

  function applyDbStats(row) {
    allStats[row.id] = {
      views: Number(row.views) || 0,
      orders: Number(row.orders) || 0,
      happyReviews: Number(row.happy_reviews) || 0,
      privateFeedback: Number(row.private_feedback) || 0
    };
    try { localStorage.setItem(STATS_KEY, JSON.stringify(allStats)); } catch (_) {}
  }

  async function initCloudBackend() {
    if (isBakedStandalone) {
      setCloudSyncUI('offline', 'Standalone');
      return;
    }
    setCloudSyncUI('syncing', 'Syncing…');
    const sdk = await waitForSupabaseSdk();
    if (!sdk) {
      setCloudSyncUI('offline', 'Offline Cache');
      return;
    }
    sbClient = sdk.createClient(SUPABASE_URL, SUPABASE_KEY, {
      auth: { persistSession: false, autoRefreshToken: false }
    });
    await fetchCloudStores({ initial: true });
    subscribeRealtimeStores();
  }

  async function fetchCloudStores(opts = {}) {
    if (!sbClient || isBakedStandalone) return false;
    try {
      const { data, error } = await sbClient
        .from('khanaqr_stores')
        .select('id,slug,restaurant,items,menu_card_photos,views,orders,happy_reviews,private_feedback,is_demo,updated_at')
        .order('created_at', { ascending: true });

      if (error || !Array.isArray(data) || !data.length) {
        setCloudSyncUI('offline', 'Offline Cache');
        return false;
      }

      const prevId = appState.activeStoreId;
      appState.stores = data.map(mapDbRowToStore);
      data.forEach(applyDbStats);

      // Preserve URL ?store= slug or previously active store
      const params = new URLSearchParams(location.search);
      const urlSlug = (params.get('store') || '').toLowerCase();
      const target =
        (urlSlug && appState.stores.find((s) => s.id.toLowerCase() === urlSlug || (s.restaurant.slug || '').toLowerCase() === urlSlug)) ||
        appState.stores.find((s) => s.id === prevId) ||
        appState.stores[0];

      appState.activeStoreId = target.id;
      saveLocalCacheOnly();
      cloudReady = true;
      setCloudSyncUI('live', 'Live Cloud');
      refreshAllViews();

      if (opts.initial) {
        recordCloudEvent('views');
      }
      if (isOwnerUnlocked() && currentView === 'admin') {
        loadOwnerCustomers();
        loadOwnerOrders();
      }
      return true;
    } catch (_) {
      setCloudSyncUI('offline', 'Offline Cache');
      return false;
    }
  }

  function subscribeRealtimeStores() {
    if (!sbClient || realtimeChannel) return;
    realtimeChannel = sbClient
      .channel('khanaqr-stores-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'khanaqr_stores' }, (payload) => {
        if (payload.eventType === 'DELETE' && payload.old?.id) {
          appState.stores = appState.stores.filter((s) => s.id !== payload.old.id);
          if (!appState.stores.length) return;
          if (appState.activeStoreId === payload.old.id) appState.activeStoreId = appState.stores[0].id;
          saveLocalCacheOnly();
          refreshAllViews();
          return;
        }
        const row = payload.new;
        if (!row || !row.id) return;
        const mapped = mapDbRowToStore(row);
        applyDbStats(row);
        const idx = appState.stores.findIndex((s) => s.id === mapped.id);
        const isCurrent = mapped.id === appState.activeStoreId;
        const wasMenuChanged = idx >= 0 && JSON.stringify(appState.stores[idx].items) !== JSON.stringify(mapped.items);

        if (idx >= 0) appState.stores[idx] = mapped;
        else appState.stores.push(mapped);
        saveLocalCacheOnly();

        if (!isSyncingCloud) {
          refreshAllViews();
          if (isCurrent && wasMenuChanged && currentView === 'menu') {
            toast('✨ Menu updated live by restaurant!');
          }
        } else {
          renderStats();
        }
      })
      .subscribe();
  }

  async function saveActiveStoreToCloud(quiet = false) {
    saveLocalCacheOnly();
    refreshQrSyncDisplays();
    if (isBakedStandalone || !sbClient) return true;

    const store = getActiveStore();
    const pin = getUnlockedPin(store.id);
    if (!pin) {
      toast('🔒 Unlock Owner Panel with your PIN to sync changes live.');
      updateOwnerGateUI();
      return false;
    }

    isSyncingCloud = true;
    setCloudSyncUI('syncing', 'Syncing…');
    try {
      const { data, error } = await sbClient.rpc('khanaqr_save_store', {
        p_store_id: store.id,
        p_pin: pin,
        p_slug: store.restaurant.slug || store.id,
        p_restaurant: store.restaurant,
        p_items: store.items,
        p_menu_card_photos: store.menuCardPhotos || []
      });

      if (error) {
        isSyncingCloud = false;
        if (error.code === '42501') {
          setUnlockedPin(store.id, '');
          updateOwnerGateUI();
          toast('Invalid Owner PIN — please unlock again.');
        } else {
          setCloudSyncUI('offline', 'Sync Error');
          toast(`Cloud sync error: ${error.message || 'Check connection'}`);
        }
        return false;
      }

      if (data) {
        const updated = mapDbRowToStore(data);
        const idx = appState.stores.findIndex((s) => s.id === updated.id);
        if (idx >= 0) appState.stores[idx] = updated;
        saveLocalCacheOnly();
      }
      cloudReady = true;
      setCloudSyncUI('live', 'Live Cloud');
      refreshQrSyncDisplays();
      if (!quiet) toast('✅ Saved & synced live to your QR menu!');
      return true;
    } catch (_) {
      setCloudSyncUI('offline', 'Offline Cache');
      if (!quiet) toast('Saved locally — will need internet to sync live QR.');
      return false;
    } finally {
      setTimeout(() => { isSyncingCloud = false; }, 350);
    }
  }

  async function recordCloudEvent(eventName) {
    if (isBakedStandalone || !sbClient) return;
    try {
      await sbClient.rpc('khanaqr_record_event', {
        p_store_id: getActiveStore().id,
        p_event: eventName
      });
    } catch (_) {}
  }

  /* ---------------- Local State Helpers ---------------- */
  function loadAppState() {
    try {
      const bakedEl = document.getElementById('khanaqr-baked-state');
      if (bakedEl && bakedEl.textContent.trim()) {
        const baked = JSON.parse(bakedEl.textContent);
        if (baked && Array.isArray(baked.stores) && baked.stores.length) {
          isBakedStandalone = true;
          return baked;
        }
      }
    } catch (_) {}

    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.stores) && parsed.stores.length) return parsed;
      }
    } catch (_) {}

    return JSON.parse(JSON.stringify(DEFAULT_APP_STATE));
  }

  function saveLocalCacheOnly() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(appState));
    } catch (_) {
      toast('Local storage full — try uploading smaller photos or removing unused cards.');
    }
  }

  function saveAppState() {
    saveLocalCacheOnly();
    saveActiveStoreToCloud(true);
  }

  function getActiveStore() {
    let st = appState.stores.find((s) => s.id === appState.activeStoreId);
    if (!st) {
      st = appState.stores[0];
      appState.activeStoreId = st.id;
    }
    if (!Array.isArray(st.menuCardPhotos)) st.menuCardPhotos = [];
    if (!Array.isArray(st.items)) st.items = [];
    if (!st.restaurant.serviceMode) st.restaurant.serviceMode = 'tables';
    if (typeof st.restaurant.isOpen !== 'boolean') st.restaurant.isOpen = true;
    return st;
  }

  function loadStats() {
    try {
      const raw = localStorage.getItem(STATS_KEY);
      if (raw) return JSON.parse(raw);
    } catch (_) {}
    return {};
  }

  function getStoreStats() {
    const id = getActiveStore().id;
    if (!allStats[id]) allStats[id] = { views: 0, orders: 0, happyReviews: 0, privateFeedback: 0 };
    return allStats[id];
  }

  function bumpStat(key, cloudEvent) {
    const s = getStoreStats();
    s[key] = (s[key] || 0) + 1;
    try { localStorage.setItem(STATS_KEY, JSON.stringify(allStats)); } catch (_) {}
    renderStats();
    if (cloudEvent) recordCloudEvent(cloudEvent);
  }

  function esc(str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
    }[c]));
  }

  function formatPhone(raw) {
    return String(raw || '').replace(/[^\d]/g, '');
  }

  function extract10DigitMobile(raw) {
    const digits = formatPhone(raw);
    if (digits.length >= 10) return digits.slice(-10);
    return digits;
  }

  function initials(name) {
    return String(name || 'KQ')
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((w) => w[0] || '')
      .join('')
      .toUpperCase() || 'KQ';
  }

  function toast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('show'), 2900);
  }

  function copyText(text, okMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(() => toast(okMsg)).catch(() => fallbackCopy(text, okMsg));
    } else {
      fallbackCopy(text, okMsg);
    }
  }

  function fallbackCopy(text, okMsg) {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    ta.remove();
    toast(okMsg);
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }

  function defaultBaseUrl() {
    if (location.protocol === 'http:' || location.protocol === 'https:') {
      return location.origin + location.pathname;
    }
    return 'https://khanaqr1.netlify.app/';
  }

  function buildStoreUrl(extraParams = {}) {
    const rawBase = (document.getElementById('standeeBaseUrl')?.value || '').trim() || defaultBaseUrl();
    const base = rawBase.split('?')[0].split('#')[0] || defaultBaseUrl();
    const store = getActiveStore();
    const params = [];
    if (!isBakedStandalone) {
      params.push(`store=${encodeURIComponent(store.restaurant.slug || store.id)}`);
    }
    Object.entries(extraParams).forEach(([k, v]) => {
      if (v) params.push(`${k}=${encodeURIComponent(v)}`);
    });
    return params.length ? `${base}?${params.join('&')}` : base;
  }

  function syncBrowserUrlToStore() {
    if (isBakedStandalone || !history.replaceState) return;
    if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
    const params = new URLSearchParams(location.search);
    const store = getActiveStore();
    params.set('store', store.restaurant.slug || store.id);
    if (currentView && currentView !== 'menu') params.set('view', currentView);
    else params.delete('view');
    const next = `${location.pathname}?${params.toString()}`;
    history.replaceState(null, '', next);
  }

  /* ---------------- QR Photo Auto-Capture Decoder ---------------- */
  function parseUpiPayload(rawText) {
    const text = String(rawText || '').trim();
    if (!text) return null;
    if (/^upi:\/\//i.test(text)) {
      try {
        const qIndex = text.indexOf('?');
        const query = qIndex >= 0 ? text.slice(qIndex + 1) : '';
        const params = new URLSearchParams(query);
        const pa = params.get('pa') || '';
        const pn = params.get('pn') || '';
        const mobMatch = pa.match(/^(\d{10})@/);
        return {
          raw: text,
          upiId: pa,
          payeeName: pn ? decodeURIComponent(pn.replace(/\+/g, ' ')) : '',
          mobile: mobMatch ? mobMatch[1] : ''
        };
      } catch (_) {}
    }
    const directMatch = text.match(/([a-zA-Z0-9._-]{2,}@[a-zA-Z]{2,})/);
    if (directMatch) {
      const pa = directMatch[1];
      const mobMatch = pa.match(/^(\d{10})@/);
      return { raw: text, upiId: pa, payeeName: '', mobile: mobMatch ? mobMatch[1] : '' };
    }
    return { raw: text, upiId: '', payeeName: '', mobile: '' };
  }

  async function decodeQrFromImageDataUrl(dataUrl) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = async () => {
        if ('BarcodeDetector' in window) {
          try {
            const detector = new BarcodeDetector({ formats: ['qr_code'] });
            const results = await detector.detect(img);
            if (results && results.length && results[0].rawValue) return resolve(results[0].rawValue);
          } catch (_) {}
        }
        if (typeof window.jsQR === 'function') {
          const scales = [1, 0.7, 1.4, 0.45];
          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          for (const s of scales) {
            const w = Math.max(120, Math.min(1400, Math.round(img.width * s)));
            const h = Math.max(120, Math.min(1400, Math.round(img.height * s)));
            canvas.width = w;
            canvas.height = h;
            ctx.fillStyle = '#FFFFFF';
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);
            try {
              const imageData = ctx.getImageData(0, 0, w, h);
              const code = window.jsQR(imageData.data, w, h, { inversionAttempts: 'attemptBoth' });
              if (code && code.data) return resolve(code.data);
            } catch (_) {}
          }
        }
        resolve(null);
      };
      img.onerror = () => resolve(null);
      img.src = dataUrl;
    });
  }

  function compressImage(file, maxW = 800, quality = 0.8) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          const scale = Math.min(1, maxW / img.width);
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.onerror = reject;
        img.src = e.target.result;
      };
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  /* ---------------- Smart GMB / Google Review Link Parser ---------------- */
  function parseGmbLink(input) {
    const raw = String(input || '').trim();
    if (!raw) return { ok: false, url: '', note: 'Please paste a Google Review, Google Maps, or Place ID link.' };

    if (/g\.page\/r\//i.test(raw)) {
      const clean = raw.replace(/\/+$/, '');
      const finalUrl = /\/review$/i.test(clean) ? clean : `${clean}/review`;
      return { ok: true, url: finalUrl, note: 'Direct Google Review link detected & ready!' };
    }
    if (/writereview/i.test(raw) && /placeid=/i.test(raw)) {
      return { ok: true, url: raw, note: 'Direct Google Review popup link verified!' };
    }
    const pidParam = raw.match(/[?&](?:placeid|place_id|query_place_id)=([A-Za-z0-9_-]+)/i);
    if (pidParam && pidParam[1]) {
      return {
        ok: true,
        url: `https://search.google.com/local/writereview?placeid=${encodeURIComponent(pidParam[1])}`,
        note: `Place ID extracted (${pidParam[1]}) → Converted to direct review link!`
      };
    }
    const rawChij = raw.match(/\b(ChIJ[A-Za-z0-9_-]{15,})\b/);
    if (rawChij && rawChij[1]) {
      return {
        ok: true,
        url: `https://search.google.com/local/writereview?placeid=${encodeURIComponent(rawChij[1])}`,
        note: `Place ID detected (${rawChij[1]}) → Converted to direct review link!`
      };
    }
    if (/^https?:\/\/(www\.)?(google\.|maps\.app\.goo\.gl|goo\.gl\/maps|g\.page)/i.test(raw)) {
      return {
        ok: true,
        url: raw,
        note: 'Google link saved! For the fastest 1-tap review popup, copy the "Ask for reviews" link (g.page/r/...) from your Google Business Profile.'
      };
    }
    if (/^https?:\/\//i.test(raw)) {
      return { ok: true, url: raw, note: 'Custom review link saved.' };
    }
    return { ok: false, url: '', note: 'Could not recognize that link. Paste a full https:// Google link or a ChIJ... Place ID.' };
  }

  /* ---------------- URL Query Parameters ---------------- */
  function applyUrlParams() {
    const params = new URLSearchParams(location.search);
    const storeSlug = params.get('store');
    if (storeSlug) {
      const found = appState.stores.find(
        (s) => s.id.toLowerCase() === storeSlug.toLowerCase() || (s.restaurant.slug || '').toLowerCase() === storeSlug.toLowerCase()
      );
      if (found) appState.activeStoreId = found.id;
    }

    const tbl = params.get('table');
    if (tbl) {
      const label = /^\d+$/.test(tbl) ? `Table ${tbl}` : tbl;
      document.getElementById('tableBannerText').textContent = label;
      document.getElementById('tableBanner').classList.add('show');
      document.getElementById('orderTable').value = label;
      document.getElementById('standeeTable').value = /^\d+$/.test(tbl) ? tbl : 'all';
    }

    const view = params.get('view');
    if (view && document.getElementById(`view-${view}`)) {
      switchView(view, { skipUrlSync: true });
    }
  }

  /* ---------------- Navigation & Store Switching ---------------- */
  function switchView(viewName, opts = {}) {
    currentView = viewName;
    document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
    document.querySelectorAll('.nav-tab').forEach((t) => t.classList.remove('active'));
    const target = document.getElementById(`view-${viewName}`);
    const tab = document.querySelector(`.nav-tab[data-view="${viewName}"]`);
    if (target) target.classList.add('active');
    if (tab) tab.classList.add('active');
    updateFloatingCartVisibility();

    if (viewName === 'standee') renderStandee();
    if (viewName === 'review') renderMiniReviewQR();
    if (viewName === 'admin') {
      updateOwnerGateUI();
      if (isOwnerUnlocked()) {
        populateAdminAll();
        loadOwnerOrders();
        loadOwnerCustomers();
      }
      startOrdersPolling();
    } else {
      stopOrdersPolling();
    }
    if (!opts.skipUrlSync) syncBrowserUrlToStore();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function startOrdersPolling() {
    stopOrdersPolling();
    ownerOrdersPollTimer = setInterval(() => {
      if (currentView === 'admin' && isOwnerUnlocked() && sbClient) {
        loadOwnerOrders(true);
      }
    }, 25000);
  }

  function stopOrdersPolling() {
    if (ownerOrdersPollTimer) {
      clearInterval(ownerOrdersPollTimer);
      ownerOrdersPollTimer = null;
    }
  }

  function switchSubtab(name) {
    document.querySelectorAll('.subtab').forEach((b) => b.classList.toggle('active', b.dataset.subtab === name));
    document.querySelectorAll('.subpanel').forEach((p) => p.classList.toggle('active', p.id === `subpanel-${name}`));
    if (name === 'deploy') {
      renderShareLinks();
      updateSeoSchema();
      loadOwnerCustomers();
    }
    if (name === 'payment') renderAdminPaymentPreview();
    if (name === 'menu') refreshQrSyncDisplays();
    if (name === 'orders') loadOwnerOrders();
  }

  function switchStore(storeId) {
    if (!appState.stores.some((s) => s.id === storeId)) return;
    appState.activeStoreId = storeId;
    saveLocalCacheOnly();
    cart = {};
    ownerOrders = [];
    ownerCustomers = [];
    activeCategory = 'All';
    selectedStar = 0;
    document.getElementById('reviewResultArea').innerHTML = '';
    document.getElementById('ratingLabel').textContent = 'Select 1–5 stars';
    document.querySelectorAll('#starPicker .star-btn').forEach((b) => b.classList.remove('lit'));
    refreshAllViews();
    syncBrowserUrlToStore();
    closeStoreModal();
    toast(`Switched to ${getActiveStore().restaurant.name}`);
  }

  function refreshAllViews() {
    applyBranding();
    renderCategories();
    renderMenu();
    renderCart();
    renderMiniReviewQR();
    renderStandee();
    refreshQrSyncDisplays();
    updateOwnerGateUI();
    if (isOwnerUnlocked()) populateAdminAll();
    renderStats();
  }

  function refreshQrSyncDisplays() {
    const url = buildStoreUrl();
    const mini = document.getElementById('ownerMiniMenuQR');
    if (mini && window.QRKit) {
      mini.innerHTML = QRKit.toSVG(url, { size: 68, fg: '#1E1915', bg: '#FFFFFF', quiet: 2 });
    }
    const urlEl = document.getElementById('ownerLiveQrUrl');
    if (urlEl) urlEl.textContent = url;

    const count = getActiveStore().items.length;
    const statusText = document.getElementById('menuCloudStatusText');
    if (statusText && cloudReady) {
      statusText.textContent = `${count} dish${count === 1 ? '' : 'es'} live on every customer QR scan.`;
    }
    const bannerInfo = document.getElementById('standeeLiveInfo');
    if (bannerInfo && cloudReady) {
      bannerInfo.textContent = `${count} dish${count === 1 ? '' : 'es'} synced live · Scans always show latest menu`;
    }
    renderShareLinks();
  }

  function updateOwnerGateUI() {
    const store = getActiveStore();
    const gate = document.getElementById('ownerLockGate');
    const content = document.getElementById('ownerPanelContent');
    if (!gate || !content) return;

    document.getElementById('lockStoreName').textContent = store.restaurant.name;
    const hint = document.getElementById('ownerDemoHint');
    if (hint) hint.style.display = store.isDemo ? 'block' : 'none';

    const unlocked = isOwnerUnlocked();
    gate.style.display = unlocked ? 'none' : 'flex';
    content.style.display = unlocked ? 'block' : 'none';
  }

  function updateFloatingCartVisibility() {
    const count = getCartSummary().count;
    document.getElementById('floatingCart').classList.toggle('show', count > 0 && currentView === 'menu');
  }

  /* ---------------- Branding & SEO Schema ---------------- */
  function applyBranding() {
    const store = getActiveStore();
    const r = store.restaurant;
    document.documentElement.style.setProperty('--accent', r.accent || '#C2410C');
    document.title = `${r.name} — KhanaQR Live Menu, WhatsApp Order & UPI Pay`;

    const bm = document.getElementById('brandMark');
    if (r.logoImg) bm.innerHTML = `<img src="${esc(r.logoImg)}" alt="${esc(r.name)}" />`;
    else bm.textContent = initials(r.name);

    document.getElementById('topBrandName').textContent = r.name;
    document.getElementById('storeCountBadge').textContent = appState.stores.length;
    document.getElementById('adminStoreName').textContent = r.name;

    const isOpen = r.isOpen !== false;
    const dot = document.querySelector('.dot-live');
    if (dot) dot.classList.toggle('closed', !isOpen);
    document.getElementById('topBrandMeta').textContent = isOpen ? 'Open Now · 0% Commission' : 'Closed · Browse Menu';
    document.getElementById('closedBanner').style.display = isOpen ? 'none' : 'block';
    const openBtn = document.getElementById('toggleOpenStatusBtn');
    if (openBtn) openBtn.textContent = isOpen ? '🟢 Shop: Open' : '🔴 Shop: Closed';

    const offerEl = document.getElementById('offerBanner');
    if (r.offerText && r.offerText.trim()) {
      offerEl.style.display = 'flex';
      document.getElementById('offerBannerText').textContent = r.offerText.trim();
    } else {
      offerEl.style.display = 'none';
    }

    const noTable = r.serviceMode === 'notable';
    const dineBtn = document.querySelector('.mode-tab[data-mode="dinein"]');
    if (dineBtn) dineBtn.textContent = noTable ? '🛍 Counter' : '🍽 Dine-In';
    if (noTable) document.getElementById('tableBanner').classList.remove('show');
    const tblField = document.getElementById('tableNumField');
    if (tblField) tblField.style.display = (!noTable && orderMode === 'dinein') ? 'block' : 'none';

    document.getElementById('heroTitle').textContent = r.name;
    document.getElementById('heroTagline').textContent = r.tagline;
    document.getElementById('heroCuisinePill').textContent = r.cuisine;
    document.getElementById('heroAddress').textContent = `📍 ${r.address || 'Location'}`;
    document.getElementById('heroHours').textContent = `🕒 ${r.hours || 'Open Daily'}`;
    const phoneDigits = formatPhone(r.whatsapp);
    document.getElementById('heroPhone').textContent = phoneDigits ? `📞 +${phoneDigits}` : '';

    const heroImg = document.getElementById('heroImg');
    heroImg.onerror = () => { heroImg.src = fallbackImg(r.name, '#2D1E14'); };
    heroImg.src = r.heroImg || fallbackImg(r.name, '#2D1E14');

    const payPill = document.getElementById('heroPayPill');
    payPill.style.display = (r.upiId || r.paymentQrImg) ? 'inline-block' : 'none';

    document.getElementById('ctaRestName').textContent = r.name;
    document.getElementById('reviewRestName').textContent = r.name;
    document.getElementById('footerRestName').textContent = r.name;
    document.getElementById('footerAddress').textContent = r.address || '';
    document.getElementById('footerAgency').textContent = r.agencyCredit || 'Powered by KhanaQR.in · 0% Commission';

    const photosCount = (store.menuCardPhotos || []).length;
    const mcBtn = document.getElementById('openMenuCardsBtn');
    mcBtn.style.display = photosCount > 0 ? 'inline-flex' : 'none';
    document.getElementById('menuPhotosCount').textContent = photosCount;

    const gmbBadge = document.getElementById('reviewGmbStatus');
    const isPlaceholder = !r.reviewUrl || /YOUR_GOOGLE_PLACE_ID|CAFE_AROMA_REVIEW/i.test(r.reviewUrl);
    gmbBadge.className = `status-pill ${isPlaceholder ? 'warn' : 'ok'}`;
    gmbBadge.textContent = isPlaceholder ? '⚠ Demo link — update in Owner Panel' : '✅ GMB Review Link Active';

    updateSeoSchema();
  }

  function updateSeoSchema() {
    const store = getActiveStore();
    const r = store.restaurant;
    const schema = {
      '@context': 'https://schema.org',
      '@type': 'Restaurant',
      name: r.name,
      description: r.tagline,
      servesCuisine: (r.cuisine || '').split('·').map((s) => s.trim()).filter(Boolean),
      telephone: r.whatsapp ? `+${formatPhone(r.whatsapp)}` : undefined,
      address: { '@type': 'PostalAddress', streetAddress: r.address },
      openingHours: r.hours,
      hasMenu: {
        '@type': 'Menu',
        hasMenuSection: getCategories().filter((c) => c !== 'All').map((cat) => ({
          '@type': 'MenuSection',
          name: cat,
          hasMenuItem: store.items
            .filter((it) => it.category === cat)
            .map((it) => ({
              '@type': 'MenuItem',
              name: it.name,
              description: it.desc,
              offers: { '@type': 'Offer', price: String(it.price), priceCurrency: 'INR' }
            }))
        }))
      }
    };
    const json = JSON.stringify(schema, null, 2);
    const el = document.getElementById('seo-schema');
    if (el) el.textContent = json;
    const pre = document.getElementById('seoPreview');
    if (pre) pre.textContent = json;
  }

  /* ---------------- Menu Rendering ---------------- */
  function getCategories() {
    const set = new Set(['All']);
    getActiveStore().items.forEach((it) => { if (it.category) set.add(it.category); });
    return Array.from(set);
  }

  function renderCategories() {
    const bar = document.getElementById('categoryBar');
    const cats = getCategories();
    if (!cats.includes(activeCategory)) activeCategory = 'All';
    bar.innerHTML = cats
      .map((c) => `<button class="cat-chip ${c === activeCategory ? 'active' : ''}" data-cat="${esc(c)}" type="button">${esc(c)}</button>`)
      .join('');
    bar.querySelectorAll('.cat-chip').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeCategory = btn.dataset.cat;
        renderCategories();
        renderMenu();
      });
    });
  }

  function renderMenu() {
    const grid = document.getElementById('menuGrid');
    grid.classList.toggle('list-mode', menuLayout === 'list');
    const q = searchQuery.trim().toLowerCase();
    let list = getActiveStore().items.filter((it) => {
      if (activeCategory !== 'All' && it.category !== activeCategory) return false;
      if (vegOnly && !it.veg) return false;
      if (bestsellerOnly && !it.bestseller) return false;
      if (q && !(`${it.name} ${it.desc} ${it.category}`.toLowerCase().includes(q))) return false;
      return true;
    });

    if (menuSort === 'price-asc') list = list.slice().sort((a, b) => Number(a.price) - Number(b.price));
    else if (menuSort === 'price-desc') list = list.slice().sort((a, b) => Number(b.price) - Number(a.price));
    else if (menuSort === 'bestseller') list = list.slice().sort((a, b) => (b.bestseller ? 1 : 0) - (a.bestseller ? 1 : 0));

    const cntChip = document.getElementById('menuResultCount');
    if (cntChip) cntChip.textContent = `${list.length} ${list.length === 1 ? 'dish' : 'dishes'}`;

    if (!list.length) {
      grid.innerHTML = `<div class="empty-state"><strong>No dishes found</strong><p style="margin:6px 0 0;font-size:13px;">Try clearing your filters or add dishes in <b>Owner Panel → Menu &amp; Live QR</b>.</p></div>`;
      return;
    }

    grid.innerHTML = list.map((it) => {
      const qty = cart[it.id] || 0;
      const inStock = it.inStock !== false;
      const fb = fallbackImg(it.name);
      return `
        <article class="dish-card ${inStock ? '' : 'sold-out'}">
          <div class="dish-media">
            <img src="${esc(it.image || fb)}" alt="${esc(it.name)}" loading="lazy" data-fallback="${esc(fb)}" />
            ${!inStock ? '<span class="dish-tag">Sold Out</span>' : it.bestseller ? '<span class="dish-tag best">🔥 Best</span>' : `<span class="dish-tag">${esc(it.category)}</span>`}
          </div>
          <div class="dish-body">
            <div class="dish-head">
              <div class="dish-title-wrap">
                <span class="fssai ${it.veg ? '' : 'nonveg'}" title="${it.veg ? 'Vegetarian' : 'Non-Vegetarian'}"></span>
                <h3 class="dish-name">${esc(it.name)}</h3>
              </div>
            </div>
            <p class="dish-desc">${esc(it.desc)}</p>
            <div class="dish-footer">
              <div class="dish-price">₹${Number(it.price)}</div>
              ${!inStock
                ? `<span class="sold-out-pill">Unavailable</span>`
                : qty > 0
                  ? `<div class="qty-control">
                      <button type="button" data-dec="${esc(it.id)}" aria-label="Remove one">−</button>
                      <span>${qty}</span>
                      <button type="button" data-inc="${esc(it.id)}" aria-label="Add one">+</button>
                    </div>`
                  : `<button class="add-btn" type="button" data-inc="${esc(it.id)}">+ ADD</button>`}
            </div>
          </div>
        </article>`;
    }).join('');

    grid.querySelectorAll('img[data-fallback]').forEach((img) => {
      img.addEventListener('error', function onErr() {
        img.removeEventListener('error', onErr);
        img.src = img.dataset.fallback;
      });
    });

    grid.querySelectorAll('[data-inc]').forEach((b) =>
      b.addEventListener('click', () => changeQty(b.dataset.inc, 1))
    );
    grid.querySelectorAll('[data-dec]').forEach((b) =>
      b.addEventListener('click', () => changeQty(b.dataset.dec, -1))
    );
  }

  /* ---------------- Cart & Direct WhatsApp + UPI Payment ---------------- */
  function changeQty(id, delta) {
    const next = (cart[id] || 0) + delta;
    if (next <= 0) delete cart[id];
    else cart[id] = next;
    renderMenu();
    renderCart();
    if (delta > 0) {
      const btn = document.getElementById('openCartBtn');
      if (btn) {
        btn.classList.remove('pop');
        void btn.offsetWidth;
        btn.classList.add('pop');
      }
    }
  }

  function getCartSummary() {
    let count = 0;
    let subtotal = 0;
    const rows = [];
    const store = getActiveStore();
    const r = store.restaurant;
    Object.entries(cart).forEach(([id, qty]) => {
      const it = store.items.find((x) => x.id === id);
      if (!it) return;
      count += qty;
      const line = Number(it.price) * qty;
      subtotal += line;
      rows.push({ item: it, qty, line });
    });
    const pct = Math.max(0, Math.min(50, Number(r.discountPct) || 0));
    const minOrd = Math.max(0, Number(r.minOrder) || 0);
    const qualifies = pct > 0 && subtotal >= minOrd && subtotal > 0;
    const discount = qualifies ? Math.round((subtotal * pct) / 100) : 0;
    const total = Math.max(0, subtotal - discount);
    return { count, subtotal, discount, discountPct: qualifies ? pct : 0, minOrder: minOrd, total, rows };
  }

  function buildUpiUrl(amount) {
    const r = getActiveStore().restaurant;
    const upi = (r.upiId || '').trim();
    if (!upi) return '';
    const pn = encodeURIComponent(r.payeeName || r.name || 'Restaurant');
    const note = encodeURIComponent(`Order at ${r.name}`);
    const amtPart = amount > 0 ? `&am=${amount}` : '';
    return `upi://pay?pa=${encodeURIComponent(upi)}&pn=${pn}${amtPart}&cu=INR&tn=${note}`;
  }

  function renderCart() {
    const r = getActiveStore().restaurant;
    const { count, subtotal, discount, discountPct, minOrder, total, rows } = getCartSummary();
    document.getElementById('cartCount').textContent = count;
    document.getElementById('floatCount').textContent = `${count} ${count === 1 ? 'item' : 'items'}`;
    document.getElementById('floatTotal').textContent = total;
    document.getElementById('cartSubtotal').textContent = subtotal;
    document.getElementById('cartDiscount').textContent = discount;
    document.getElementById('discountLabel').textContent = `Direct Order Discount (${discountPct}%)`;
    document.getElementById('subtotalRow').style.display = discount > 0 ? 'flex' : 'none';
    document.getElementById('discountRow').style.display = discount > 0 ? 'flex' : 'none';
    document.getElementById('cartTotal').textContent = total;
    document.getElementById('qrBtnAmt').textContent = total;
    document.getElementById('ownerQrAmt').textContent = total;

    const commissionSaved = Math.round(total * 0.25);
    const moreNeeded = Number(r.discountPct) > 0 && subtotal > 0 && subtotal < minOrder ? minOrder - subtotal : 0;
    document.getElementById('savingsNote').textContent =
      moreNeeded > 0
        ? `Add ₹${moreNeeded} more to unlock ${r.discountPct}% direct discount!`
        : total > 0
          ? `0% commission · ~₹${commissionSaved + discount} saved vs delivery apps!`
          : 'Direct order goes straight to the restaurant WhatsApp.';

    updateFloatingCartVisibility();
    document.getElementById('checkoutFormWrap').style.display = count > 0 ? 'block' : 'none';

    const listEl = document.getElementById('cartItemsList');
    if (!rows.length) {
      listEl.innerHTML = `<div style="text-align:center;padding:38px 10px;color:var(--ink-muted);">
        <div style="font-size:38px;margin-bottom:8px;">🛒</div>
        <strong>Your cart is empty</strong>
        <p style="font-size:13px;margin:4px 0 0;">Tap <b>+ ADD</b> on any dish to order directly on WhatsApp.</p>
      </div>`;
    } else {
      listEl.innerHTML = rows.map(({ item, qty, line }) => `
        <div class="cart-item">
          <div class="cart-item-meta">
            <strong>${esc(item.name)}</strong>
            <span>₹${Number(item.price)} × ${qty} = <b>₹${line}</b></span>
          </div>
          <div class="qty-control">
            <button type="button" data-cdec="${esc(item.id)}">−</button>
            <span>${qty}</span>
            <button type="button" data-cinc="${esc(item.id)}">+</button>
          </div>
        </div>
      `).join('');

      listEl.querySelectorAll('[data-cinc]').forEach((b) =>
        b.addEventListener('click', () => changeQty(b.dataset.cinc, 1))
      );
      listEl.querySelectorAll('[data-cdec]').forEach((b) =>
        b.addEventListener('click', () => changeQty(b.dataset.cdec, -1))
      );
    }

    const hasUpi = Boolean((r.upiId || '').trim());
    const hasQrImg = Boolean(r.paymentQrImg);
    document.getElementById('checkoutPayCard').style.display = (hasUpi || hasQrImg) ? 'block' : 'none';
    document.getElementById('upiIdDisplay').textContent = hasUpi ? r.upiId : 'Scan official QR photo below';
    document.getElementById('upiMobileDisplay').textContent = r.upiMobile ? `Linked Mobile: +91 ${extract10DigitMobile(r.upiMobile)}` : '';
    document.getElementById('copyUpiBtn').style.display = hasUpi ? 'inline-flex' : 'none';
    document.getElementById('payAppsRow').style.display = hasUpi ? 'grid' : 'none';
    document.getElementById('toggleUpiQrBtn').style.display = hasUpi ? 'inline-flex' : 'none';
    document.getElementById('showOwnerQrBtn').style.display = hasQrImg ? 'inline-flex' : 'none';

    if (hasUpi) {
      const upiUrl = buildUpiUrl(total);
      const queryPart = upiUrl.split('?')[1] || '';
      document.getElementById('payGpayBtn').href = `tez://upi/pay?${queryPart}`;
      document.getElementById('payPhonepeBtn').href = `phonepe://pay?${queryPart}`;
      document.getElementById('payPaytmBtn').href = `paytmmp://pay?${queryPart}`;
      document.getElementById('payAnyUpiBtn').href = upiUrl;
    }

    if (hasQrImg) {
      document.getElementById('checkoutOwnerQrImg').src = r.paymentQrImg;
    }
    if (document.getElementById('upiQrWrap').style.display === 'block' && hasUpi) {
      renderUpiQr(total);
    }
  }

  function renderUpiQr(amount) {
    const url = buildUpiUrl(amount);
    if (!url) return;
    document.getElementById('upiQrSvg').innerHTML = QRKit.toSVG(url, { size: 180, fg: '#1E1915', bg: '#FFFFFF' });
  }

  function openCart() {
    document.getElementById('cartBackdrop').classList.add('open');
    const drawer = document.getElementById('cartDrawer');
    drawer.removeAttribute('inert');
    drawer.setAttribute('aria-hidden', 'false');
    drawer.classList.add('open');
  }

  function closeCart() {
    document.getElementById('cartBackdrop').classList.remove('open');
    const drawer = document.getElementById('cartDrawer');
    drawer.classList.remove('open');
    drawer.setAttribute('aria-hidden', 'true');
    drawer.setAttribute('inert', '');
  }

  async function sendWhatsappOrder() {
    const store = getActiveStore();
    const r = store.restaurant;
    const { count, subtotal, discount, discountPct, total, rows } = getCartSummary();
    if (!count) {
      toast('Add at least one dish to order.');
      return;
    }

    const name = document.getElementById('orderName').value.trim();
    const phone = document.getElementById('orderPhone').value.trim();
    const table = document.getElementById('orderTable').value.trim();
    const address = document.getElementById('orderAddress').value.trim();
    const notes = document.getElementById('orderNotes').value.trim();
    const payStatus = document.getElementById('paymentStatusSelect').value;

    if (orderMode === 'delivery' && !address) {
      toast('Please enter your delivery address.');
      document.getElementById('orderAddress').focus();
      return;
    }

    const btn = document.getElementById('sendWhatsappOrderBtn');
    btn.disabled = true;
    btn.textContent = 'Sending order…';

    let orderCode = `KQ-${Math.floor(1000 + Math.random() * 9000)}`;
    if (!isBakedStandalone && sbClient) {
      try {
        const { data } = await sbClient.rpc('khanaqr_record_order', {
          p_store_id: store.id,
          p_mode: orderMode,
          p_table_label: table,
          p_customer_name: name,
          p_customer_phone: phone,
          p_address: address,
          p_notes: notes,
          p_items: rows.map((x) => ({ id: x.item.id, name: x.item.name, qty: x.qty, price: Number(x.item.price), line: x.line })),
          p_subtotal: subtotal,
          p_discount: discount,
          p_total: total,
          p_payment_status: payStatus
        });
        if (data) orderCode = data;
      } catch (_) {}
    }

    const noTable = r.serviceMode === 'notable';
    const modeLabel = orderMode === 'dinein'
      ? (noTable ? 'Counter Order' : 'Dine-In')
      : orderMode === 'pickup' ? 'Pickup' : 'Home Delivery';

    const lines = [
      `🍽 *NEW ORDER #${orderCode} — ${r.name}*`,
      `Mode: *${modeLabel}*${!noTable && orderMode === 'dinein' && table ? ` (${table})` : ''}`,
      name ? `Name: ${name}` : null,
      phone ? `Phone: ${phone}` : null,
      orderMode === 'delivery' && address ? `Address: ${address}` : null,
      `--------------------`,
      ...rows.map((x) => `• ${x.qty} × ${x.item.name} = ₹${x.line}`),
      `--------------------`,
      discount > 0 ? `Subtotal: ₹${subtotal}` : null,
      discount > 0 ? `Discount (${discountPct}%): −₹${discount}` : null,
      `*Total Payable: ₹${total}*`,
      `Payment: *${payStatus}*${r.upiId && /UPI/i.test(payStatus) ? ` (${r.upiId})` : ''}`,
      customerPhotoData ? `Attachment: Customer will share photo (${customerPhotoName || 'image'}) right below!` : null,
      notes ? `Note: ${notes}` : null,
      `_Ordered via KhanaQR.in (0% commission)_`
    ].filter(Boolean);

    const waPhone = formatPhone(r.whatsapp);
    const waUrl = `https://wa.me/${waPhone}?text=${encodeURIComponent(lines.join('\n'))}`;

    btn.disabled = false;
    btn.textContent = '💬 Send Order on WhatsApp';

    bumpStat('orders');
    closeCart();
    document.getElementById('orderSuccessCode').textContent = `#${orderCode}`;
    document.getElementById('reopenWhatsappBtn').href = waUrl;
    document.getElementById('orderSuccessBackdrop').classList.add('open');

    window.open(waUrl, '_blank', 'noopener');
    toast(customerPhotoData ? 'WhatsApp opened! Please attach your photo in chat.' : `Order #${orderCode} sent to WhatsApp!`);
  }

  /* ---------------- Smart Google Review Booster ---------------- */
  const RATING_TEXTS = {
    1: 'Oh no — we are really sorry! 😟',
    2: 'We can definitely do better. 😔',
    3: 'Thanks for the honest feedback. 🙂',
    4: 'Glad you enjoyed it! 😊',
    5: 'Woohoo! You made our day! 🎉'
  };

  function renderMiniReviewQR() {
    const url = buildStoreUrl({ view: 'review' });
    document.getElementById('miniReviewQR').innerHTML = QRKit.toSVG(url, { size: 96, quiet: 2 });
    document.getElementById('miniReviewUrlText').textContent = url;
  }

  function selectStar(star) {
    const r = getActiveStore().restaurant;
    selectedStar = star;
    document.querySelectorAll('#starPicker .star-btn').forEach((btn) => {
      btn.classList.toggle('lit', Number(btn.dataset.star) <= star);
    });
    document.getElementById('ratingLabel').textContent = RATING_TEXTS[star] || '';
    const area = document.getElementById('reviewResultArea');

    if (star >= 4) {
      const promptText = `Loved the food and quick service at ${r.name}! Definitely recommend trying their bestsellers.`;
      area.innerHTML = `
        <div class="review-result happy">
          <div style="font-size:32px;margin-bottom:6px;">🌟 Thank You!</div>
          <h4 style="margin:0 0 6px;font-size:18px;">Would you share this on Google?</h4>
          <p style="margin:0 0 14px;font-size:13.5px;color:var(--ink-soft);">A 10-second Google review helps ${esc(r.name)} reach more food lovers.</p>
          <div style="background:var(--surface);border:1px solid #A7F3D0;border-radius:10px;padding:10px 12px;font-size:12.5px;color:var(--ink-soft);margin-bottom:14px;text-align:left;">
            <strong style="color:var(--ink);display:block;margin-bottom:4px;">Suggested wording (SEO-friendly):</strong>
            "${esc(promptText)}"
          </div>
          <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
            <a class="btn btn-whatsapp" id="goGoogleReviewBtn" href="${esc(r.reviewUrl || '#')}" target="_blank" rel="noopener">⭐ Open Google Review Page</a>
            <button class="btn btn-outline" id="copyReviewDraftBtn" type="button">Copy Text</button>
          </div>
        </div>
      `;
      document.getElementById('goGoogleReviewBtn').addEventListener('click', () => {
        bumpStat('happyReviews', 'happy_reviews');
        toast('Thank you for supporting us on Google!');
      });
      document.getElementById('copyReviewDraftBtn').addEventListener('click', () => {
        copyText(promptText, 'Review draft copied!');
      });
    } else {
      const issues = ['Slow Service', 'Food Taste', 'Cold Food', 'Billing Issue', 'Cleanliness', 'Order Mix-up'];
      selectedIssues.clear();
      area.innerHTML = `
        <div class="review-result concern">
          <h4 style="margin:0 0 4px;font-size:17px;">Send Private Feedback to the Owner</h4>
          <p style="margin:0;font-size:13px;color:var(--ink-soft);">Does not post publicly. Goes straight to the owner's WhatsApp so we can fix it fast.</p>
          <div class="review-chips">
            ${issues.map((iss) => `<button class="issue-chip" data-issue="${esc(iss)}" type="button">${esc(iss)}</button>`).join('')}
          </div>
          <div class="field">
            <label for="privFeedbackText">What went wrong?</label>
            <textarea id="privFeedbackText" placeholder="Share table number or details..."></textarea>
          </div>
          <div class="field">
            <label for="privFeedbackPhone">Your Phone / Name (optional)</label>
            <input id="privFeedbackPhone" type="text" placeholder="Optional for callback or apology voucher" />
          </div>
          <button class="btn btn-primary" id="sendPrivFeedbackBtn" type="button" style="width:100%;">💬 Send Privately to Owner on WhatsApp</button>
        </div>
      `;
      area.querySelectorAll('.issue-chip').forEach((chip) => {
        chip.addEventListener('click', () => {
          const val = chip.dataset.issue;
          if (selectedIssues.has(val)) selectedIssues.delete(val);
          else selectedIssues.add(val);
          chip.classList.toggle('selected');
        });
      });
      document.getElementById('sendPrivFeedbackBtn').addEventListener('click', () => {
        const details = document.getElementById('privFeedbackText').value.trim();
        const contact = document.getElementById('privFeedbackPhone').value.trim();
        const msg = [
          `⚠️ *PRIVATE FEEDBACK (${selectedStar}★) — ${r.name}*`,
          selectedIssues.size ? `Issues: ${Array.from(selectedIssues).join(', ')}` : null,
          details ? `Details: ${details}` : `Details: Guest rated ${selectedStar} stars.`,
          contact ? `Guest Contact: ${contact}` : null
        ].filter(Boolean).join('\n');
        bumpStat('privateFeedback', 'private_feedback');
        window.open(`https://wa.me/${formatPhone(r.whatsapp)}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
        toast('Sent privately to owner WhatsApp.');
      });
    }
  }

  /* ---------------- Printable Table QR Standee Studio ---------------- */
  function getStandeePayload() {
    const purpose = document.getElementById('standeePurpose').value;
    const tbl = document.getElementById('standeeTable').value;
    const r = getActiveStore().restaurant;
    if (purpose === 'pay') {
      return buildUpiUrl(0) || `upi://pay?pa=yourupi@ybl&pn=${encodeURIComponent(r.name)}&cu=INR`;
    }
    const extra = {};
    if (purpose === 'review') extra.view = 'review';
    if (tbl && tbl !== 'all') extra.table = tbl;
    return buildStoreUrl(extra);
  }

  function renderStandee() {
    const r = getActiveStore().restaurant;
    const purpose = document.getElementById('standeePurpose').value;
    const tbl = document.getElementById('standeeTable').value;
    const headline = document.getElementById('standeeHeadline').value.trim() || 'Scan to View Menu & Order';
    const cta = document.getElementById('standeeCta').value.trim() || 'Instant WhatsApp order';
    const wifiName = document.getElementById('standeeWifiName').value.trim();
    const wifiPass = document.getElementById('standeeWifiPass').value.trim();
    const payload = getStandeePayload();

    const card = document.getElementById('standeePreview');
    card.className = `standee-card theme-${standeeTheme}`;
    document.getElementById('standeeUrlField').style.display = purpose === 'pay' ? 'none' : 'block';

    const noTable = r.serviceMode === 'notable';
    const badgeText = tbl === 'all'
      ? (purpose === 'review' ? 'SHARE A REVIEW' : purpose === 'pay' ? 'SCAN & PAY' : noTable ? 'ORDER AT COUNTER' : 'SCAN & ORDER')
      : (/^\d+$/.test(tbl) ? `TABLE ${tbl}` : tbl.toUpperCase());

    document.getElementById('spBadge').textContent = badgeText;
    document.getElementById('spBrand').textContent = r.name;
    document.getElementById('spCuisine').textContent = purpose === 'pay' && r.upiId ? `UPI: ${r.upiId}` : r.cuisine;
    document.getElementById('spHeadline').textContent = headline;
    document.getElementById('spCta').textContent = cta;
    document.getElementById('spFooter').textContent = r.agencyCredit || 'Powered by KhanaQR.in · 0% Commission';

    const qrFg = standeeTheme === 'spice' ? '#7C2D12' : '#1E1915';
    const qrFrame = document.getElementById('spQR');
    if (purpose === 'pay' && r.paymentQrImg) {
      qrFrame.innerHTML = `<img src="${esc(r.paymentQrImg)}" alt="Payment QR" style="width:196px;height:196px;object-fit:contain;display:block;border-radius:8px;" />`;
    } else {
      qrFrame.innerHTML = QRKit.toSVG(payload, { size: 196, fg: qrFg, bg: '#FFFFFF', quiet: 3 });
    }

    const feat = document.getElementById('spFeatures');
    feat.innerHTML = purpose === 'review'
      ? '<span>⭐ 5-Star Support</span><span>💬 Direct Feedback</span><span>❤ Local Love</span>'
      : purpose === 'pay'
        ? '<span>🔵 GPay</span><span>🟣 PhonePe</span><span>🩵 Paytm</span>'
        : '<span>📸 Photo Menu</span><span>💬 WhatsApp Order</span><span>💳 UPI Pay</span>';

    const wifiEl = document.getElementById('spWifi');
    if (wifiName) {
      wifiEl.style.display = 'block';
      wifiEl.textContent = `📶 Free Wi-Fi: ${wifiName}${wifiPass ? `  |  Pass: ${wifiPass}` : ''}`;
    } else {
      wifiEl.style.display = 'none';
    }

    document.getElementById('spEncodedUrl').textContent = purpose === 'pay' && r.paymentQrImg ? 'Official uploaded payment QR photo' : payload;
    const openLink = document.getElementById('testLiveQrLinkBtn');
    if (openLink) {
      openLink.href = purpose === 'pay' ? buildStoreUrl() : payload;
      openLink.style.display = purpose === 'pay' ? 'none' : 'inline-flex';
    }
  }

  function printBulkTableSheet() {
    const count = Math.max(2, Math.min(20, Number(document.getElementById('bulkTableCount').value) || 6));
    const r = getActiveStore().restaurant;
    const purpose = document.getElementById('standeePurpose').value;
    const grid = document.getElementById('bulkPrintGrid');
    const cards = [];
    for (let i = 1; i <= count; i++) {
      const extra = { table: String(i) };
      if (purpose === 'review') extra.view = 'review';
      const url = buildStoreUrl(extra);
      cards.push(`
        <div class="bulk-card">
          <div class="bulk-badge">TABLE ${i}</div>
          <h4>${esc(r.name)}</h4>
          ${QRKit.toSVG(url, { size: 170, fg: '#1E1915', bg: '#FFFFFF', quiet: 2 })}
          <p><strong>${purpose === 'review' ? 'Scan to Rate Us' : 'Scan for Live Menu & Order'}</strong></p>
          <p>${esc(r.agencyCredit || 'Powered by KhanaQR.in')}</p>
        </div>
      `);
    }
    grid.innerHTML = cards.join('');
    document.body.classList.add('bulk-printing');
    window.print();
    setTimeout(() => document.body.classList.remove('bulk-printing'), 400);
  }

  function downloadStandeePNG() {
    const r = getActiveStore().restaurant;
    const purpose = document.getElementById('standeePurpose').value;
    const tbl = document.getElementById('standeeTable').value;
    const headline = document.getElementById('standeeHeadline').value.trim() || 'Scan to View Menu & Order';
    const cta = document.getElementById('standeeCta').value.trim() || 'Instant WhatsApp Order';
    const wifiName = document.getElementById('standeeWifiName').value.trim();
    const wifiPass = document.getElementById('standeeWifiPass').value.trim();
    const payload = getStandeePayload();

    const W = 1020, H = 1480;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');

    const palettes = {
      luxury: { bg1: '#1E1915', bg2: '#2D231C', border: '#D9A441', ink: '#FAF6F0', badgeBg: '#D9A441', badgeInk: '#1E1915', qrFg: '#1E1915' },
      spice: { bg1: '#C2410C', bg2: '#7C2D12', border: '#FDBA74', ink: '#FFF7ED', badgeBg: '#FFF7ED', badgeInk: '#9A3412', qrFg: '#7C2D12' },
      minimal: { bg1: '#FFFFFF', bg2: '#FAF6F0', border: '#1E1915', ink: '#1E1915', badgeBg: '#1E1915', badgeInk: '#FFFFFF', qrFg: '#1E1915' }
    };
    const p = palettes[standeeTheme] || palettes.luxury;

    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, p.bg1);
    grad.addColorStop(1, p.bg2);
    ctx.fillStyle = grad;
    roundRect(ctx, 20, 20, W - 40, H - 40, 56);
    ctx.fill();
    ctx.lineWidth = 10;
    ctx.strokeStyle = p.border;
    ctx.stroke();

    const noTable = r.serviceMode === 'notable';
    const badgeText = tbl === 'all'
      ? (purpose === 'review' ? 'SHARE A REVIEW' : purpose === 'pay' ? 'SCAN & PAY' : noTable ? 'ORDER AT COUNTER' : 'SCAN & ORDER')
      : (/^\d+$/.test(tbl) ? `TABLE ${tbl}` : tbl.toUpperCase());
    ctx.font = '800 32px system-ui, Segoe UI, sans-serif';
    const bw = Math.max(280, ctx.measureText(badgeText).width + 90);
    ctx.fillStyle = p.badgeBg;
    roundRect(ctx, (W - bw) / 2, 100, bw, 74, 37);
    ctx.fill();
    ctx.fillStyle = p.badgeInk;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(badgeText, W / 2, 138);

    ctx.fillStyle = p.ink;
    ctx.font = '700 76px Georgia, serif';
    wrapCenter(ctx, r.name, W / 2, 265, W - 140, 82);

    ctx.globalAlpha = 0.82;
    ctx.font = '500 32px system-ui, Segoe UI, sans-serif';
    ctx.fillText(purpose === 'pay' && r.upiId ? `UPI: ${r.upiId}` : r.cuisine, W / 2, 345);
    ctx.globalAlpha = 1;

    const qrBoxSize = 590;
    const qrX = (W - qrBoxSize) / 2;
    const qrY = 420;
    ctx.fillStyle = '#FFFFFF';
    roundRect(ctx, qrX, qrY, qrBoxSize, qrBoxSize, 42);
    ctx.fill();

    const finishExport = () => {
      ctx.fillStyle = p.ink;
      ctx.font = '800 50px system-ui, Segoe UI, sans-serif';
      wrapCenter(ctx, headline, W / 2, 1095, W - 140, 58);

      ctx.globalAlpha = 0.88;
      ctx.font = '500 33px system-ui, Segoe UI, sans-serif';
      wrapCenter(ctx, cta, W / 2, 1175, W - 140, 42);
      ctx.globalAlpha = 1;

      ctx.font = '700 26px system-ui, Segoe UI, sans-serif';
      const featLine = purpose === 'review'
        ? '★ 5-Star Support   •   Direct Feedback   •   Local Love'
        : purpose === 'pay'
          ? 'GPay   •   PhonePe   •   Paytm   •   Any UPI'
          : 'Photo Menu   •   WhatsApp Order   •   UPI Pay';
      ctx.fillText(featLine, W / 2, 1258);

      if (wifiName) {
        ctx.globalAlpha = 0.85;
        ctx.font = '600 28px system-ui, Segoe UI, sans-serif';
        ctx.fillText(`Free Wi-Fi: ${wifiName}${wifiPass ? `  |  Pass: ${wifiPass}` : ''}`, W / 2, 1340);
        ctx.globalAlpha = 1;
      }

      ctx.globalAlpha = 0.65;
      ctx.font = '500 24px system-ui, Segoe UI, sans-serif';
      ctx.fillText(r.agencyCredit || 'Powered by KhanaQR.in · 0% Commission', W / 2, 1405);
      ctx.globalAlpha = 1;

      canvas.toBlob((blob) => {
        if (blob) {
          downloadBlob(blob, `${makeSlug(r.name)}-${purpose}-${makeSlug(tbl)}-khanaqr.png`);
          toast('High-res QR Standee PNG downloaded!');
        }
      }, 'image/png');
    };

    if (purpose === 'pay' && r.paymentQrImg) {
      const img = new Image();
      img.onload = () => { ctx.drawImage(img, qrX + 30, qrY + 30, 530, 530); finishExport(); };
      img.onerror = () => {
        const qrCanvas = document.createElement('canvas');
        QRKit.drawToCanvas(qrCanvas, payload, { size: 530, fg: p.qrFg, bg: '#FFFFFF', quiet: 3 });
        ctx.drawImage(qrCanvas, qrX + 30, qrY + 30, 530, 530);
        finishExport();
      };
      img.src = r.paymentQrImg;
    } else {
      const qrCanvas = document.createElement('canvas');
      QRKit.drawToCanvas(qrCanvas, payload, { size: 530, fg: p.qrFg, bg: '#FFFFFF', quiet: 3 });
      ctx.drawImage(qrCanvas, qrX + 30, qrY + 30, 530, 530);
      finishExport();
    }
  }

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function wrapCenter(ctx, text, x, y, maxW, lineH) {
    const words = String(text).split(' ');
    let line = '';
    const lines = [];
    for (const w of words) {
      const test = line ? line + ' ' + w : w;
      if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; }
      else line = test;
    }
    if (line) lines.push(line);
    lines.slice(0, 2).forEach((ln, idx) => ctx.fillText(ln, x, y + idx * lineH));
  }

  /* ---------------- Owner Panel Populate, Orders & CRM ---------------- */
  function renderStats() {
    const s = getStoreStats();
    document.getElementById('statViews').textContent = s.views || 0;
    document.getElementById('statOrders').textContent = s.orders || 0;
    document.getElementById('statHappyReviews').textContent = s.happyReviews || 0;
    document.getElementById('statPrivateFeedback').textContent = s.privateFeedback || 0;
  }

  function populateAdminAll() {
    const store = getActiveStore();
    const r = store.restaurant;
    document.getElementById('cfgName').value = r.name || '';
    document.getElementById('cfgSlug').value = r.slug || store.id;
    document.getElementById('cfgTagline').value = r.tagline || '';
    document.getElementById('cfgCuisine').value = r.cuisine || '';
    document.getElementById('cfgAccent').value = r.accent || '#C2410C';
    document.getElementById('cfgWhatsapp').value = r.whatsapp || '';
    document.getElementById('cfgHours').value = r.hours || '';
    document.getElementById('cfgServiceMode').value = r.serviceMode || 'tables';
    document.getElementById('cfgOfferText').value = r.offerText || '';
    document.getElementById('cfgDiscountPct').value = r.discountPct || '';
    document.getElementById('cfgMinOrder').value = r.minOrder || '';
    document.getElementById('cfgAddress').value = r.address || '';
    document.getElementById('cfgAgency').value = r.agencyCredit || '';
    document.getElementById('cfgLogoImg').value = r.logoImg || '';
    document.getElementById('cfgHeroImg').value = r.heroImg || '';
    document.getElementById('gmbRawInput').value = r.gmbRaw || '';
    document.getElementById('cfgReviewUrl').value = r.reviewUrl || '';
    document.getElementById('testGmbLinkBtn').href = r.reviewUrl || '#';

    document.getElementById('cfgUpiMobile').value = r.upiMobile || '';
    document.getElementById('cfgPayeeName').value = r.payeeName || r.name || '';
    document.getElementById('cfgUpi').value = r.upiId || '';
    const qrWrap = document.getElementById('uploadedPayQrWrap');
    if (r.paymentQrImg) {
      qrWrap.style.display = 'block';
      document.getElementById('uploadedPayQrImg').src = r.paymentQrImg;
    } else {
      qrWrap.style.display = 'none';
    }
    renderAdminPaymentPreview();
    renderAdminItems();
    renderAdminMenuCardThumbs();
    refreshQrSyncDisplays();
    renderCustomerCrm();
    renderOrdersQueue();
    updateSeoSchema();
    renderStats();
  }

  async function loadOwnerCustomers() {
    if (isBakedStandalone || !sbClient) return;
    const store = getActiveStore();
    const pin = getUnlockedPin(store.id);
    if (!pin) return;
    try {
      const { data, error } = await sbClient.rpc('khanaqr_get_customers', {
        p_store_id: store.id,
        p_pin: pin
      });
      if (!error && Array.isArray(data)) {
        ownerCustomers = data;
        renderCustomerCrm();
      }
    } catch (_) {}
  }

  function renderCustomerCrm() {
    const store = getActiveStore();
    const list = ownerCustomers || [];
    const cnt = document.getElementById('customerCount');
    const box = document.getElementById('customerListBox');
    if (!cnt || !box) return;
    cnt.textContent = list.length;
    if (!list.length) {
      box.innerHTML = `<div style="font-size:12.5px;color:var(--ink-muted);padding:10px;background:var(--bg);border-radius:10px;border:1px dashed var(--line);">Customers who enter their phone number at checkout appear here privately for repeat WhatsApp offers.</div>`;
      return;
    }
    const r = store.restaurant;
    box.innerHTML = list.map((c) => {
      const offerMsg = encodeURIComponent(`Hi ${c.name}! ${r.offerText || `Special welcome back offer at ${r.name}!`} Order direct on WhatsApp (0% extra fee): ${buildStoreUrl()}`);
      const revMsg = encodeURIComponent(`Hi ${c.name}, thank you for visiting ${r.name}! Please share a quick rating: ${buildStoreUrl({ view: 'review' })}`);
      return `
        <div class="cust-row">
          <div style="min-width:0;">
            <strong>${esc(c.name)}</strong>
            <span>+91 ${esc(c.phone)} · ${c.orders} order(s) · ₹${c.spent || 0}</span>
          </div>
          <div style="display:flex;gap:5px;flex-shrink:0;">
            <a class="btn btn-outline btn-sm" href="https://wa.me/91${esc(c.phone)}?text=${offerMsg}" target="_blank" rel="noopener">Offer</a>
            <a class="btn btn-whatsapp btn-sm" href="https://wa.me/91${esc(c.phone)}?text=${revMsg}" target="_blank" rel="noopener">⭐</a>
          </div>
        </div>`;
    }).join('');
  }

  async function loadOwnerOrders(quiet = false) {
    if (isBakedStandalone || !sbClient) return;
    const store = getActiveStore();
    const pin = getUnlockedPin(store.id);
    if (!pin) return;
    try {
      const { data, error } = await sbClient.rpc('khanaqr_get_orders', {
        p_store_id: store.id,
        p_pin: pin
      });
      if (!error && Array.isArray(data)) {
        ownerOrders = data;
        renderOrdersQueue();
        if (!quiet) toast(`Loaded ${data.length} order(s).`);
      }
    } catch (_) {}
  }

  function renderOrdersQueue() {
    const box = document.getElementById('ordersQueueBox');
    const badge = document.getElementById('newOrdersBadge');
    const newCount = ownerOrders.filter((o) => o.status === 'new').length;
    if (badge) {
      badge.textContent = newCount;
      badge.style.display = newCount > 0 ? 'inline-grid' : 'none';
    }
    if (!box) return;
    if (!ownerOrders.length) {
      box.innerHTML = `<div class="empty-state" style="grid-column:1/-1;"><strong>No orders yet</strong><p style="margin:6px 0 0;font-size:13px;">Orders sent from your live QR menu will appear here automatically with Order IDs.</p></div>`;
      return;
    }

    box.innerHTML = ownerOrders.map((o) => {
      const itemsHtml = (Array.isArray(o.items) ? o.items : [])
        .map((it) => `<div>${Number(it.qty)} × ${esc(it.name)} <b>₹${Number(it.line || it.price * it.qty)}</b></div>`)
        .join('');
      const created = o.created_at ? new Date(o.created_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
      const waCust = o.customer_phone && o.customer_phone.length === 10
        ? `<a class="btn btn-whatsapp btn-sm" href="https://wa.me/91${esc(o.customer_phone)}?text=${encodeURIComponent(`Hi ${o.customer_name || 'Guest'}, update on your order #${o.order_code}: Status is now ${o.status.toUpperCase()}!`)}" target="_blank" rel="noopener">WhatsApp</a>`
        : '';
      return `
        <div class="order-card status-${esc(o.status)}">
          <div class="order-card-head">
            <div>
              <div class="order-code">#${esc(o.order_code)}</div>
              <div class="order-meta">${esc(o.mode.toUpperCase())}${o.table_label ? ` · ${esc(o.table_label)}` : ''} · ${esc(created)}</div>
            </div>
            <span class="order-status-pill ${esc(o.status)}">${esc(o.status)}</span>
          </div>
          <div style="font-size:13px;">
            <strong>${esc(o.customer_name || 'Guest')}</strong>${o.customer_phone ? ` · +91 ${esc(o.customer_phone)}` : ''}
            ${o.address ? `<div style="font-size:12px;color:var(--ink-soft);">📍 ${esc(o.address)}</div>` : ''}
          </div>
          <div class="order-items-mini">${itemsHtml}</div>
          <div style="display:flex;justify-content:space-between;align-items:center;font-size:13.5px;">
            <span>Total</span><strong>₹${Number(o.total)}</strong>
          </div>
          ${o.notes ? `<div style="font-size:12px;color:var(--accent);">Note: ${esc(o.notes)}</div>` : ''}
          <div class="order-actions-row">
            ${o.status === 'new' ? `<button class="btn btn-primary btn-sm" data-order-st="preparing" data-oid="${esc(o.id)}" type="button">Start Preparing</button>` : ''}
            ${o.status === 'preparing' ? `<button class="btn btn-primary btn-sm" data-order-st="ready" data-oid="${esc(o.id)}" type="button">Mark Ready</button>` : ''}
            ${o.status === 'ready' ? `<button class="btn btn-dark btn-sm" data-order-st="completed" data-oid="${esc(o.id)}" type="button">Complete</button>` : ''}
            ${waCust}
          </div>
        </div>
      `;
    }).join('');

    box.querySelectorAll('[data-order-st]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const oid = btn.dataset.oid;
        const status = btn.dataset.orderSt;
        const store = getActiveStore();
        const pin = getUnlockedPin(store.id);
        if (!sbClient || !pin) return;
        btn.disabled = true;
        const { error } = await sbClient.rpc('khanaqr_update_order_status', {
          p_store_id: store.id,
          p_pin: pin,
          p_order_id: oid,
          p_status: status
        });
        if (!error) {
          const found = ownerOrders.find((x) => x.id === oid);
          if (found) found.status = status;
          renderOrdersQueue();
          toast(`Order marked ${status.toUpperCase()}!`);
        } else {
          btn.disabled = false;
          toast('Could not update order status.');
        }
      });
    });
  }

  function renderAdminPaymentPreview() {
    const upi = (document.getElementById('cfgUpi').value || '').trim();
    const payee = (document.getElementById('cfgPayeeName').value || getActiveStore().restaurant.name).trim();
    const box = document.getElementById('adminUpiLiveQr');
    const txt = document.getElementById('adminUpiPreviewText');
    if (upi) {
      const uri = `upi://pay?pa=${encodeURIComponent(upi)}&pn=${encodeURIComponent(payee)}&cu=INR`;
      box.innerHTML = QRKit.toSVG(uri, { size: 86, quiet: 2 });
      txt.textContent = `${payee} · ${upi}`;
    } else {
      box.innerHTML = `<div style="width:86px;height:86px;display:grid;place-items:center;font-size:11px;color:var(--ink-muted);text-align:center;">No UPI ID yet</div>`;
      txt.textContent = 'Upload a QR photo or pick a mobile + UPI app';
    }
  }

  function renderAdminItems() {
    const items = getActiveStore().items;
    document.getElementById('adminItemCount').textContent = items.length;
    const list = document.getElementById('adminItemList');
    if (!items.length) {
      list.innerHTML = `<div class="empty-state"><strong>No menu items yet</strong><p style="margin:6px 0 0;font-size:13px;">Add your first dish on the left — it syncs live to your QR immediately!</p></div>`;
      return;
    }
    list.innerHTML = items.map((it) => {
      const fb = fallbackImg(it.name);
      const inStock = it.inStock !== false;
      return `
        <div class="admin-item">
          <img src="${esc(it.image || fb)}" alt="${esc(it.name)}" data-fb="${esc(fb)}" />
          <div class="admin-item-info">
            <strong>${esc(it.name)} ${it.bestseller ? '🔥' : ''} ${inStock ? '' : '<span style="color:var(--nonveg);font-size:11px;">(Sold Out)</span>'}</strong>
            <span>${esc(it.category)} · ${it.veg ? 'Veg' : 'Non-Veg'} · <b>₹${Number(it.price)}</b></span>
          </div>
          <div class="admin-item-actions">
            <button class="btn btn-outline btn-sm" type="button" data-stock="${esc(it.id)}" title="Toggle In Stock">${inStock ? '✓' : 'Off'}</button>
            <button class="btn btn-outline btn-sm" type="button" data-edit="${esc(it.id)}">Edit</button>
            <button class="btn btn-outline btn-sm" type="button" data-del="${esc(it.id)}" style="color:var(--nonveg);">✕</button>
          </div>
        </div>
      `;
    }).join('');

    list.querySelectorAll('img[data-fb]').forEach((img) => {
      img.addEventListener('error', () => { img.src = img.dataset.fb; }, { once: true });
    });

    list.querySelectorAll('[data-stock]').forEach((b) =>
      b.addEventListener('click', () => {
        const it = getActiveStore().items.find((x) => x.id === b.dataset.stock);
        if (!it) return;
        it.inStock = it.inStock === false;
        saveActiveStoreToCloud(true);
        renderMenu();
        renderAdminItems();
        toast(`${it.name} marked ${it.inStock ? 'In Stock' : 'Sold Out'} (synced live!).`);
      })
    );

    list.querySelectorAll('[data-edit]').forEach((b) =>
      b.addEventListener('click', () => {
        const it = getActiveStore().items.find((x) => x.id === b.dataset.edit);
        if (!it) return;
        document.getElementById('itemId').value = it.id;
        document.getElementById('itemName').value = it.name;
        document.getElementById('itemPrice').value = it.price;
        document.getElementById('itemCategory').value = it.category;
        document.getElementById('itemVeg').value = it.veg ? 'veg' : 'nonveg';
        document.getElementById('itemDesc').value = it.desc;
        document.getElementById('itemImage').value = it.image || '';
        document.getElementById('itemBestseller').checked = !!it.bestseller;
        document.getElementById('itemInStock').checked = it.inStock !== false;
        document.getElementById('saveItemBtn').textContent = 'Update Dish & Sync to QR';
        document.getElementById('itemName').focus();
      })
    );

    list.querySelectorAll('[data-del]').forEach((b) =>
      b.addEventListener('click', () => {
        const store = getActiveStore();
        store.items = store.items.filter((x) => x.id !== b.dataset.del);
        delete cart[b.dataset.del];
        saveActiveStoreToCloud(true);
        renderCategories();
        renderMenu();
        renderCart();
        renderAdminItems();
        updateSeoSchema();
        toast('Dish removed & synced live.');
      })
    );
  }

  /* ---------------- Menu Card OCR Scanner & Smart Dish Parser ---------------- */
  function loadTesseract() {
    if (typeof window.Tesseract !== 'undefined') return Promise.resolve(window.Tesseract);
    if (tesseractLoadPromise) return tesseractLoadPromise;
    tesseractLoadPromise = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
      s.async = true;
      s.onload = () => resolve(window.Tesseract);
      s.onerror = () => {
        tesseractLoadPromise = null;
        reject(new Error('Could not load OCR engine. Check internet connection.'));
      };
      document.head.appendChild(s);
    });
    return tesseractLoadPromise;
  }

  function preprocessForOcr(dataUrl, mode = 'soft') {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const targetMax = 1900;
        const scale = img.width < 1200 ? Math.min(2.2, targetMax / img.width) : Math.min(1, targetMax / img.width);
        const w = Math.round(img.width * scale);
        const h = Math.round(img.height * scale);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        try {
          const id = ctx.getImageData(0, 0, w, h);
          const d = id.data;
          let sum = 0;
          for (let i = 0; i < d.length; i += 16) sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          const avg = sum / (d.length / 16);
          const invert = avg < 105;
          for (let i = 0; i < d.length; i += 4) {
            let g = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
            if (invert) g = 255 - g;
            let val;
            if (mode === 'sharp') {
              const boosted = (g - 128) * 1.9 + 128;
              val = boosted > 152 ? 255 : boosted < 95 ? 0 : Math.round(boosted);
            } else {
              val = Math.max(0, Math.min(255, Math.round((g - 128) * 1.2 + 128)));
            }
            d[i] = d[i + 1] = d[i + 2] = val;
          }
          ctx.putImageData(id, 0, 0);
        } catch (_) {}
        resolve(canvas.toDataURL('image/png'));
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    });
  }

  function readFileAsDataUrl(file) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = reject;
      r.readAsDataURL(file);
    });
  }

  const NONVEG_RE = /\b(chicken|mutton|egg|eggs|fish|prawn|prawns|shrimp|crab|keema|lamb|beef|pork|meat|bacon|salami|ham|wings|lollipop|seekh|shawarma|tandoori\s+murgh|murgh|gosht|machli)\b/i;
  const NOISE_RE = /\b(gst|tax|cgst|sgst|phone|mobile|call|tel|whatsapp|address|road|street|open|close|timing|hours|welcome|thank\s+you|menu\s+card|order\s+now|follow\s+us|instagram|facebook|www\.|\.com|\.in|home\s+delivery|free\s+delivery|table\s+no)\b/i;
  const CATEGORY_HINT_RE = /^(starters?|appetizers?|main\s+course|mains?|breads?|roti|naan|rice|biryani|pulao|noodles|chinese|momos?|soups?|salads?|sandwiches?|burgers?|pizzas?|pasta|rolls?|wraps?|snacks?|chaat|thali|combos?|beverages?|drinks?|mocktails?|shakes?|coffee|tea|chai|juices?|desserts?|sweets?|ice\s*cream|breakfast|south\s+indian|north\s+indian|tandoor|specials?|sides?|accompaniments?|sizzlers?|fries|bakery|cakes?|pastries)\b/i;

  function toTitleCase(str) {
    return str.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()).trim();
  }

  function normalizeOcrPriceToken(tok) {
    const fixed = String(tok || '').replace(/[Oo]/g, '0').replace(/[Il|]/g, '1').replace(/[^\d.]/g, '');
    const n = Math.round(Number(fixed));
    return Number.isFinite(n) && n >= 10 && n <= 4999 ? n : 0;
  }

  function parseMenuTextToDishes(rawText) {
    const lines = String(rawText || '').replace(/[¦]/g, ' ').split(/\r?\n/).map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l.length >= 2);
    const dishes = [];
    const seen = new Set();
    let currentCategory = 'Menu Items';
    let pendingDishName = '';

    const pushDish = (rawName, priceNum, desc) => {
      let name = String(rawName || '')
        .replace(/[._•·\-–—:|]+$/g, '')
        .replace(/^[•·\-*#)\d.\s]+/, '')
        .replace(/[₹$]/g, '')
        .replace(/\b(?:rs\.?|inr)\s*$/i, '')
        .replace(/\s+/g, ' ')
        .trim();
      if (!name || name.length < 2 || name.length > 62) return false;
      if (!/[a-zA-Z]{2,}/.test(name)) return false;
      if (NOISE_RE.test(name)) return false;
      if (!priceNum || priceNum < 10 || priceNum > 4999) return false;

      name = toTitleCase(name);
      const key = `${name.toLowerCase()}_${priceNum}`;
      if (seen.has(key)) return false;
      seen.add(key);

      dishes.push({ checked: true, name, price: priceNum, category: currentCategory, veg: !NONVEG_RE.test(name), desc: desc || 'Freshly prepared to order.' });
      return true;
    };

    for (const rawLine of lines) {
      if (/\b\d{8,}\b/.test(rawLine)) { pendingDishName = ''; continue; }
      if (NOISE_RE.test(rawLine) && !/(?:₹|rs\.?|inr)\s*\d+/i.test(rawLine)) { pendingDishName = ''; continue; }

      const priceOnly = rawLine.match(/^(?:₹|rs\.?|inr|[$r])?\.?\s*([\dOoIl]{2,4})(?:\.\d{1,2})?\s*(?:\/-)?\s*$/i);
      if (priceOnly && pendingDishName) {
        if (pushDish(pendingDishName, normalizeOcrPriceToken(priceOnly[1]), 'Scanned from menu card')) { pendingDishName = ''; continue; }
      }

      const multi = Array.from(rawLine.matchAll(/([A-Za-z][A-Za-z\s&'()]{2,30}?)\s*(?:[-–—:.•·\s]+)\s*(?:₹|rs\.?|inr|\$)?\s*([\dOoIl]{2,4})(?:\.\d{1,2})?\s*(?:\/-)?(?=\s+[A-Za-z]|\s*$)/gi));
      if (multi.length >= 2) {
        let addedAny = false;
        for (const m of multi) { if (pushDish(m[1], normalizeOcrPriceToken(m[2]), 'Scanned from menu card')) addedAny = true; }
        if (addedAny) { pendingDishName = ''; continue; }
      }

      const dualMatch = rawLine.match(/^(.*?)\s+(?:₹|rs\.?|inr|\$)?\s*([\dOoIl]{2,4})\s*[/|]\s*(?:₹|rs\.?|inr|\$)?\s*([\dOoIl]{2,4})\s*(?:\/-)?\s*$/i);
      if (dualMatch) {
        const p1 = normalizeOcrPriceToken(dualMatch[2]);
        const p2 = normalizeOcrPriceToken(dualMatch[3]);
        if (pushDish(dualMatch[1], p1, p2 ? `Half ₹${p1} / Full ₹${p2}` : 'Scanned from menu card')) { pendingDishName = ''; continue; }
      }

      const singleMatch = rawLine.match(/^(.*?)\s*(?:[-–—:.•·\s]+)\s*(?:₹|rs\.?|inr|\$)?\s*([\dOoIl]{2,4})(?:\.\d{1,2})?\s*(?:\/-)?\s*$/i);
      if (singleMatch) {
        if (pushDish(singleMatch[1], normalizeOcrPriceToken(singleMatch[2]), 'Scanned from menu card')) { pendingDishName = ''; continue; }
      }

      const cleaned = rawLine.replace(/^[\-*•·#:\s]+|[\-*•·#:\s]+$/g, '').trim();
      if (cleaned.length >= 3 && cleaned.length <= 30 && !/\d/.test(cleaned)) {
        if (CATEGORY_HINT_RE.test(cleaned) || (cleaned === cleaned.toUpperCase() && /^[A-Z\s&]+$/.test(cleaned) && cleaned.split(' ').length <= 3)) {
          if (!/^(MENU|FOOD|PRICE|VEG|NON\s*VEG|OUR|THE|HOTEL|CAFE|RESTAURANT)$/i.test(cleaned)) currentCategory = toTitleCase(cleaned);
          pendingDishName = '';
        } else {
          pendingDishName = cleaned;
        }
      } else {
        pendingDishName = '';
      }
    }
    return dishes;
  }

  function addDishesDirectlyToMenu(dishes) {
    const store = getActiveStore();
    const existingKeys = new Set(store.items.map((it) => `${it.name.toLowerCase()}_${Number(it.price)}`));
    const baseTime = Date.now();
    let added = 0;
    dishes.forEach((d, idx) => {
      const name = String(d.name || '').trim();
      const price = Number(d.price) || 0;
      if (!name || price <= 0) return;
      const key = `${name.toLowerCase()}_${price}`;
      if (existingKeys.has(key)) return;
      existingKeys.add(key);
      store.items.push({
        id: `d${baseTime}_${idx}`,
        name,
        category: (d.category || 'Specials').trim(),
        price,
        veg: !!d.veg,
        bestseller: false,
        inStock: true,
        desc: d.desc || 'Freshly prepared to order.',
        image: d.image || autoMatchFoodPhoto(name, d.category, !!d.veg)
      });
      added++;
    });

    if (added > 0) {
      saveActiveStoreToCloud(true);
      renderCategories();
      renderMenu();
      renderAdminItems();
      updateSeoSchema();
      toast(`🎉 ${added} dishes added & synced live to your QR!`);
    }
    return added;
  }

  function handleExtractedDishes(dishes, rawText, sourceLabel) {
    const status = document.getElementById('menuOcrStatus');
    const rawDet = document.getElementById('ocrRawDetails');
    const rawArea = document.getElementById('ocrRawTextArea');
    if (rawText && rawArea && rawDet) { rawArea.value = rawText.trim(); rawDet.style.display = 'block'; }

    if (!dishes.length) {
      status.className = 'status-box warn';
      status.innerHTML = `⚠️ Could not clearly detect dishes and prices from this photo. Open <b>Show Raw Text Detected</b> below, or use <b>Paste Menu Text</b> / <b>Add Sample Menu</b>.`;
      return;
    }

    const autoAdd = document.getElementById('ocrAutoAddToggle')?.checked !== false;
    if (autoAdd) {
      const added = addDishesDirectlyToMenu(dishes);
      status.className = 'status-box ok';
      status.innerHTML = added > 0
        ? `✅ <b>${added} dishes added &amp; synced live</b> to your QR menu! Edit details or photos below anytime.`
        : `ℹ️ All ${dishes.length} detected dishes are already in your menu.`;
      document.getElementById('ocrReviewPanel').style.display = 'none';
      document.getElementById('adminItemList').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } else {
      status.className = 'status-box ok';
      status.innerHTML = `✅ <b>${dishes.length} dishes detected!</b> Review below and click <b>Add Selected Items to Live Menu</b>.`;
      renderOcrReviewPanel(dishes, sourceLabel);
    }
  }

  function renderOcrReviewPanel(candidates, sourceLabel) {
    ocrCandidates = candidates;
    const panel = document.getElementById('ocrReviewPanel');
    const list = document.getElementById('ocrDishList');
    document.getElementById('ocrDetectedCount').textContent = candidates.length;
    if (!candidates.length) { panel.style.display = 'none'; return; }

    list.innerHTML = candidates.map((d, idx) => `
      <div class="ocr-dish-row" data-ocr-idx="${idx}">
        <input type="checkbox" data-ocr-field="checked" ${d.checked ? 'checked' : ''} aria-label="Include dish" />
        <input type="text" data-ocr-field="name" value="${esc(d.name)}" placeholder="Dish name" />
        <input type="number" data-ocr-field="price" value="${Number(d.price)}" min="1" placeholder="₹" />
        <input type="text" class="ocr-cat" data-ocr-field="category" value="${esc(d.category)}" placeholder="Category" />
        <select class="ocr-veg" data-ocr-field="veg">
          <option value="veg" ${d.veg ? 'selected' : ''}>Veg</option>
          <option value="nonveg" ${!d.veg ? 'selected' : ''}>Non-Veg</option>
        </select>
      </div>
    `).join('');

    list.querySelectorAll('[data-ocr-idx]').forEach((row) => {
      const idx = Number(row.dataset.ocrIdx);
      row.querySelectorAll('[data-ocr-field]').forEach((inp) => {
        inp.addEventListener('input', () => {
          const f = inp.dataset.ocrField;
          if (f === 'checked') ocrCandidates[idx].checked = inp.checked;
          else if (f === 'price') ocrCandidates[idx].price = Number(inp.value) || 0;
          else if (f === 'veg') ocrCandidates[idx].veg = inp.value === 'veg';
          else ocrCandidates[idx][f] = inp.value.trim();
        });
      });
    });

    panel.style.display = 'block';
    panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    toast(`${candidates.length} dishes detected from ${sourceLabel}! Review & click Add.`);
  }

  async function runMenuCardOcr(dataUrl, label = 'menu card') {
    const status = document.getElementById('menuOcrStatus');
    const progWrap = document.getElementById('menuOcrProgressWrap');
    const progFill = document.getElementById('menuOcrProgressFill');

    status.style.display = 'block';
    status.className = 'status-box';
    status.textContent = `🔍 Preparing OCR scanner for ${label}...`;
    progWrap.style.display = 'block';
    progFill.style.width = '8%';

    try {
      const Tesseract = await loadTesseract();
      status.textContent = `📖 Pass 1: Reading dishes & prices from ${label}...`;
      const softImg = await preprocessForOcr(dataUrl, 'soft');
      const res1 = await Tesseract.recognize(softImg, 'eng', {
        logger: (m) => {
          if (m && typeof m.progress === 'number') {
            const pct = Math.max(10, Math.round(m.progress * 65));
            progFill.style.width = pct + '%';
            if (m.status === 'recognizing text') status.textContent = `📖 Scanning menu card... ${pct}%`;
          }
        }
      });

      let bestText = res1?.data?.text || '';
      let dishes = parseMenuTextToDishes(bestText);

      if (dishes.length < 2) {
        status.textContent = `🔎 Pass 2: Enhancing contrast for colorful/multi-column menu...`;
        const sharpImg = await preprocessForOcr(dataUrl, 'sharp');
        const res2 = await Tesseract.recognize(sharpImg, 'eng', {
          tessedit_pageseg_mode: '11',
          logger: (m) => {
            if (m && typeof m.progress === 'number') progFill.style.width = (65 + Math.round(m.progress * 35)) + '%';
          }
        });
        const text2 = res2?.data?.text || '';
        const dishes2 = parseMenuTextToDishes(text2);
        if (dishes2.length > dishes.length) { dishes = dishes2; bestText = text2; }
      }

      progFill.style.width = '100%';
      setTimeout(() => { progWrap.style.display = 'none'; }, 500);
      handleExtractedDishes(dishes, bestText, label);
    } catch (err) {
      progWrap.style.display = 'none';
      status.className = 'status-box warn';
      status.textContent = `⚠️ Auto-scan failed (${err.message || 'network issue'}). Your photo was saved — try Paste Menu Text or Add Sample Menu.`;
    }
  }

  function renderAdminMenuCardThumbs() {
    const photos = getActiveStore().menuCardPhotos || [];
    const el = document.getElementById('adminMenuCardThumbs');
    if (!photos.length) { el.innerHTML = ''; return; }
    el.innerHTML = photos.map((src, idx) => `
      <div class="mc-thumb">
        <img src="${esc(src)}" alt="Menu card page ${idx + 1}" />
        <button type="button" data-rm-mc="${idx}" aria-label="Delete photo">✕</button>
        <button type="button" class="mc-thumb-scan" data-scan-mc="${idx}" title="Scan dishes from this card">✨ Scan</button>
      </div>
    `).join('');
    el.querySelectorAll('[data-rm-mc]').forEach((b) =>
      b.addEventListener('click', () => {
        getActiveStore().menuCardPhotos.splice(Number(b.dataset.rmMc), 1);
        saveActiveStoreToCloud(true);
        applyBranding();
        renderAdminMenuCardThumbs();
        toast('Menu card photo removed & synced.');
      })
    );
    el.querySelectorAll('[data-scan-mc]').forEach((b) =>
      b.addEventListener('click', () => {
        const src = getActiveStore().menuCardPhotos[Number(b.dataset.scanMc)];
        if (src) runMenuCardOcr(src, `Page ${Number(b.dataset.scanMc) + 1}`);
      })
    );
  }

  function renderShareLinks() {
    const box = document.getElementById('shareLinksBox');
    if (!box) return;
    const links = [
      { label: 'Live Menu QR Link', url: buildStoreUrl() },
      { label: 'Table 1 QR Link', url: buildStoreUrl({ table: '1' }) },
      { label: 'Smart Google Review Link', url: buildStoreUrl({ view: 'review' }) }
    ];
    box.innerHTML = links.map((l) => `
      <div class="share-link-row">
        <div style="min-width:0;">
          <strong style="display:block;font-size:12.5px;">${esc(l.label)}</strong>
          <code>${esc(l.url)}</code>
        </div>
        <button class="btn btn-outline btn-sm" type="button" data-copy-link="${esc(l.url)}">Copy</button>
      </div>
    `).join('');
    box.querySelectorAll('[data-copy-link]').forEach((b) =>
      b.addEventListener('click', () => copyText(b.dataset.copyLink, 'Live link copied!'))
    );
  }

  function clearItemForm() {
    document.getElementById('itemForm').reset();
    document.getElementById('itemId').value = '';
    document.getElementById('itemInStock').checked = true;
    document.getElementById('saveItemBtn').textContent = 'Add Dish & Sync to QR';
  }

  /* ---------------- Standalone Client HTML Exporter ---------------- */
  async function exportStandaloneClientHtml() {
    const store = getActiveStore();
    const bakedPayload = JSON.stringify({ activeStoreId: store.id, stores: [store] }).replace(/<\/script/gi, '<\\/script');
    try {
      const [htmlRes, cssRes, qrRes, appRes] = await Promise.all([
        fetch('index.html'), fetch('styles.css'), fetch('qr.js'), fetch('app.js')
      ]);
      if (!htmlRes.ok || !cssRes.ok || !qrRes.ok || !appRes.ok) throw new Error('Fetch failed');
      let html = await htmlRes.text();
      html = html.replace('<link rel="stylesheet" href="styles.css" />', `<style>\n${await cssRes.text()}\n</style>`);
      html = html.replace('<script id="khanaqr-baked-state" type="application/json"></script>', `<script id="khanaqr-baked-state" type="application/json">${bakedPayload}</script>`);
      html = html.replace('<script src="qr.js"></script>', `<script>\n${await qrRes.text()}\n</script>`);
      html = html.replace('<script src="app.js"></script>', `<script>\n${await appRes.text()}\n</script>`);
      downloadBlob(new Blob([html], { type: 'text/html;charset=utf-8' }), `${makeSlug(store.restaurant.slug || store.restaurant.name)}-khanaqr.html`);
      toast('Standalone offline HTML downloaded!');
    } catch (_) {
      downloadBlob(new Blob([JSON.stringify(store, null, 2)], { type: 'application/json' }), `${makeSlug(store.restaurant.slug || store.restaurant.name)}-khanaqr.json`);
      toast('Exported JSON backup.');
    }
  }

  /* ---------------- Modals & Escape Handling ---------------- */
  function openStoreModal() {
    renderStoreModalList();
    document.getElementById('storeModalBackdrop').classList.add('open');
  }

  function closeStoreModal() {
    document.getElementById('storeModalBackdrop').classList.remove('open');
  }

  function closeAllOverlays() {
    closeStoreModal();
    closeCart();
    document.getElementById('menuCardModalBackdrop').classList.remove('open');
    document.getElementById('orderSuccessBackdrop').classList.remove('open');
  }

  function renderStoreModalList() {
    const list = document.getElementById('storeList');
    list.innerHTML = appState.stores.map((s) => {
      const active = s.id === appState.activeStoreId;
      return `
        <div class="store-row ${active ? 'active' : ''}">
          <div style="min-width:0;">
            <strong>${esc(s.restaurant.name)} ${active ? '✅' : ''}</strong>
            <span>${esc(s.restaurant.cuisine)} · ${s.items.length} dishes · ?store=${esc(s.restaurant.slug || s.id)}</span>
          </div>
          ${active
            ? `<span class="status-pill ok">Active</span>`
            : `<button class="btn btn-primary btn-sm" type="button" data-pick-store="${esc(s.id)}">Open</button>`}
        </div>
      `;
    }).join('');
    list.querySelectorAll('[data-pick-store]').forEach((b) =>
      b.addEventListener('click', () => switchStore(b.dataset.pickStore))
    );
  }

  function openMenuCardLightbox() {
    const store = getActiveStore();
    document.getElementById('menuCardModalTitle').textContent = `${store.restaurant.name} — Original Menu Card`;
    const gal = document.getElementById('menuCardModalGallery');
    gal.className = 'modal-body menu-card-gallery';
    gal.innerHTML = (store.menuCardPhotos || []).map((src, i) => `<img src="${esc(src)}" alt="Menu card page ${i + 1}" />`).join('');
    document.getElementById('menuCardModalBackdrop').classList.add('open');
  }

  /* ---------------- Event Bindings ---------------- */
  function bindEvents() {
    // Global Escape key handler for all modals & drawer
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeAllOverlays();
    });

    // Theme toggle
    document.getElementById('themeToggleBtn').addEventListener('click', () => {
      const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
      applyTheme(isDark ? 'warm' : 'dark');
    });

    // Top nav
    document.querySelectorAll('.nav-tab').forEach((t) => t.addEventListener('click', () => switchView(t.dataset.view)));
    document.querySelectorAll('[data-go-view]').forEach((b) => b.addEventListener('click', () => switchView(b.dataset.goView)));
    document.querySelectorAll('.subtab').forEach((b) => b.addEventListener('click', () => switchSubtab(b.dataset.subtab)));

    // Owner PIN Unlock Form
    document.getElementById('ownerPinForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const store = getActiveStore();
      const pin = document.getElementById('ownerPinInput').value.trim();
      const errBox = document.getElementById('ownerPinError');
      const btn = document.getElementById('ownerPinSubmitBtn');
      errBox.style.display = 'none';

      if (pin.length < 4) {
        errBox.style.display = 'block';
        errBox.textContent = 'PIN must be at least 4 characters.';
        return;
      }
      btn.disabled = true;
      btn.textContent = 'Verifying…';
      try {
        if (!sbClient) throw new Error('Cloud connection unavailable. Check internet and refresh.');
        const { data: ok, error } = await sbClient.rpc('khanaqr_verify_pin', { p_store_id: store.id, p_pin: pin });
        if (error) throw new Error(error.message || 'Verification failed.');
        if (!ok) {
          errBox.style.display = 'block';
          errBox.textContent = store.isDemo
            ? 'Incorrect PIN. For demo stores, try 1234.'
            : 'Incorrect Owner PIN. Please try again.';
        } else {
          setUnlockedPin(store.id, pin);
          document.getElementById('ownerPinInput').value = '';
          updateOwnerGateUI();
          populateAdminAll();
          loadOwnerOrders(true);
          loadOwnerCustomers();
          toast(`🔓 Unlocked ${store.restaurant.name} Owner Panel!`);
        }
      } catch (err) {
        errBox.style.display = 'block';
        errBox.textContent = err.message || 'Could not verify PIN.';
      } finally {
        btn.disabled = false;
        btn.textContent = 'Unlock Owner Panel';
      }
    });

    document.getElementById('lockOwnerBtn').addEventListener('click', () => {
      setUnlockedPin(getActiveStore().id, '');
      ownerOrders = [];
      ownerCustomers = [];
      updateOwnerGateUI();
      toast('Owner Panel locked.');
    });

    document.getElementById('lockSwitchStoreBtn').addEventListener('click', openStoreModal);
    document.getElementById('lockCreateStoreBtn').addEventListener('click', () => {
      openStoreModal();
      setTimeout(() => document.getElementById('nsName').focus(), 100);
    });

    // Change Owner PIN
    document.getElementById('changePinForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const store = getActiveStore();
      const oldPin = document.getElementById('oldPinInput').value.trim();
      const newPin = document.getElementById('newPinInput').value.trim();
      if (!sbClient) return;
      const { error } = await sbClient.rpc('khanaqr_change_pin', {
        p_store_id: store.id,
        p_old_pin: oldPin,
        p_new_pin: newPin
      });
      if (error) {
        toast(`Could not update PIN: ${error.message || 'Check current PIN'}`);
      } else {
        setUnlockedPin(store.id, newPin);
        e.target.reset();
        toast('🔐 Owner PIN updated successfully!');
      }
    });

    // Live Orders Refresh
    document.getElementById('refreshOrdersBtn').addEventListener('click', () => loadOwnerOrders(false));

    // Store Switcher modals
    document.getElementById('openStoreModalBtn').addEventListener('click', openStoreModal);
    document.getElementById('switchStoreTopBtn').addEventListener('click', openStoreModal);
    document.getElementById('addRestaurantTopBtn').addEventListener('click', () => {
      openStoreModal();
      setTimeout(() => document.getElementById('nsName').focus(), 100);
    });
    document.getElementById('closeStoreModalBtn').addEventListener('click', closeStoreModal);
    document.getElementById('storeModalBackdrop').addEventListener('click', (e) => {
      if (e.target.id === 'storeModalBackdrop') closeStoreModal();
    });

    // Order Confirmation Modal
    document.getElementById('closeOrderSuccessBtn').addEventListener('click', () => {
      document.getElementById('orderSuccessBackdrop').classList.remove('open');
    });
    document.getElementById('orderSuccessBackdrop').addEventListener('click', (e) => {
      if (e.target.id === 'orderSuccessBackdrop') e.currentTarget.classList.remove('open');
    });
    document.getElementById('orderSuccessRateBtn').addEventListener('click', () => {
      document.getElementById('orderSuccessBackdrop').classList.remove('open');
      switchView('review');
    });

    // New Restaurant QR upload auto-capture
    document.getElementById('nsQrFile').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const status = document.getElementById('nsQrStatus');
      status.textContent = 'Scanning QR...';
      try {
        const dataUrl = await compressImage(file, 900, 0.85);
        pendingNewStoreQrImg = dataUrl;
        const decoded = await decodeQrFromImageDataUrl(dataUrl);
        const parsed = parseUpiPayload(decoded);
        if (parsed && parsed.upiId) {
          pendingNewStoreUpi = parsed.upiId;
          pendingNewStorePayee = parsed.payeeName || '';
          status.textContent = `✅ Auto-captured: ${parsed.upiId}`;
        } else {
          pendingNewStoreUpi = '';
          pendingNewStorePayee = '';
          status.textContent = '📷 QR photo saved (enter mobile/UPI above too)';
        }
      } catch (_) {
        status.textContent = 'Could not read image.';
      }
    });

    // Create New Restaurant / Café (writes directly to Supabase Cloud!)
    document.getElementById('newStoreForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('createStoreSubmitBtn');
      const name = document.getElementById('nsName').value.trim();
      const cuisine = document.getElementById('nsCuisine').value.trim() || 'Restaurant · Café';
      const whatsapp = formatPhone(document.getElementById('nsWhatsapp').value);
      const mob10 = extract10DigitMobile(whatsapp);
      const pin = document.getElementById('nsOwnerPin').value.trim();
      const handle = document.getElementById('nsUpiApp').value || '@ybl';
      const address = document.getElementById('nsAddress').value.trim() || 'Your City';
      const gmbRaw = document.getElementById('nsGmb').value.trim();
      const gmbParsed = parseGmbLink(gmbRaw);

      if (pin.length < 4) {
        toast('Owner PIN must be at least 4 digits.');
        return;
      }

      let slug = makeSlug(name);
      if (appState.stores.some((s) => s.id === slug || (s.restaurant.slug || '') === slug)) {
        slug = `${slug}-${Date.now().toString().slice(-4)}`;
      }

      const restaurant = {
        name,
        slug,
        tagline: `Order fresh directly from ${name} on WhatsApp — zero extra app charges.`,
        cuisine,
        whatsapp: whatsapp || '919876543210',
        upiMobile: mob10,
        payeeName: pendingNewStorePayee || name,
        upiId: pendingNewStoreUpi || (mob10 ? `${mob10}${handle}` : ''),
        paymentQrImg: pendingNewStoreQrImg || '',
        gmbRaw,
        reviewUrl: gmbParsed.ok ? gmbParsed.url : '',
        address,
        hours: '10:00 AM – 11:00 PM',
        serviceMode: document.getElementById('nsServiceMode').value || 'tables',
        isOpen: true,
        offerText: '',
        discountPct: 0,
        minOrder: 0,
        accent: '#C2410C',
        logoImg: '',
        heroImg: 'https://images.unsplash.com/photo-1517248135467-4c7edcad34c4?auto=format&fit=crop&w=1400&q=80',
        agencyCredit: 'Powered by KhanaQR.in · 0% Commission'
      };
      const starterItems = [{
        id: 'd' + Date.now(),
        name: 'Chef Special Combo',
        category: 'Specials',
        price: 249,
        veg: true,
        bestseller: true,
        inStock: true,
        desc: 'Edit this dish or add your own menu items & photos in Owner Panel.',
        image: 'https://images.unsplash.com/photo-1585937421612-70a008356fbe?auto=format&fit=crop&w=800&q=80'
      }];

      btn.disabled = true;
      btn.textContent = 'Creating in Cloud…';
      try {
        if (!sbClient) throw new Error('Cloud connection unavailable. Check internet.');
        const { data, error } = await sbClient.rpc('khanaqr_create_store', {
          p_id: slug,
          p_slug: slug,
          p_restaurant: restaurant,
          p_items: starterItems,
          p_menu_card_photos: [],
          p_pin: pin
        });
        if (error) throw new Error(error.message || 'Could not create store.');

        const created = data ? mapDbRowToStore(data) : { id: slug, isDemo: false, restaurant, items: starterItems, menuCardPhotos: [] };
        pendingNewStoreQrImg = '';
        pendingNewStoreUpi = '';
        pendingNewStorePayee = '';
        document.getElementById('newStoreForm').reset();
        document.getElementById('nsQrStatus').textContent = '';

        setUnlockedPin(created.id, pin);
        if (!appState.stores.some((s) => s.id === created.id)) appState.stores.push(created);
        switchStore(created.id);
        switchView('admin');
        switchSubtab('menu');
        toast(`🚀 ${name} created in the cloud! Your live QR is ready.`);
      } catch (err) {
        toast(`Error: ${err.message || 'Could not create restaurant.'}`);
      } finally {
        btn.disabled = false;
        btn.textContent = 'Create Cloud Restaurant & Generate Live QR';
      }
    });

    // Menu Card Photos Lightbox
    document.getElementById('openMenuCardsBtn').addEventListener('click', openMenuCardLightbox);
    document.getElementById('closeMenuCardModalBtn').addEventListener('click', () => {
      document.getElementById('menuCardModalBackdrop').classList.remove('open');
    });
    document.getElementById('menuCardModalBackdrop').addEventListener('click', (e) => {
      if (e.target.id === 'menuCardModalBackdrop') e.currentTarget.classList.remove('open');
    });

    // Menu toolbar & Layout toggle & Sort
    document.getElementById('menuSearch').addEventListener('input', (e) => { searchQuery = e.target.value; renderMenu(); });
    document.getElementById('vegOnlyBtn').addEventListener('click', (e) => {
      vegOnly = !vegOnly;
      e.currentTarget.classList.toggle('active', vegOnly);
      renderMenu();
    });
    document.getElementById('bestsellerOnlyBtn').addEventListener('click', (e) => {
      bestsellerOnly = !bestsellerOnly;
      e.currentTarget.classList.toggle('active', bestsellerOnly);
      renderMenu();
    });
    document.getElementById('menuSortSelect').addEventListener('change', (e) => { menuSort = e.target.value; renderMenu(); });
    document.querySelectorAll('.layout-btn').forEach((btn) =>
      btn.addEventListener('click', () => {
        document.querySelectorAll('.layout-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        menuLayout = btn.dataset.layout;
        renderMenu();
      })
    );
    document.getElementById('clearTableBtn').addEventListener('click', () => {
      document.getElementById('tableBanner').classList.remove('show');
      openCart();
      document.getElementById('orderTable').focus();
    });

    // Cart Drawer
    document.getElementById('openCartBtn').addEventListener('click', openCart);
    document.getElementById('floatOpenCartBtn').addEventListener('click', openCart);
    document.getElementById('heroOrderBtn').addEventListener('click', openCart);
    document.getElementById('closeCartBtn').addEventListener('click', closeCart);
    document.getElementById('cartBackdrop').addEventListener('click', closeCart);

    document.querySelectorAll('.mode-tab').forEach((tab) =>
      tab.addEventListener('click', () => {
        document.querySelectorAll('.mode-tab').forEach((t) => t.classList.remove('active'));
        tab.classList.add('active');
        orderMode = tab.dataset.mode;
        const noTable = getActiveStore().restaurant.serviceMode === 'notable';
        document.getElementById('tableNumField').style.display = (!noTable && orderMode === 'dinein') ? 'block' : 'none';
        document.getElementById('addressField').style.display = orderMode === 'delivery' ? 'block' : 'none';
      })
    );

    // Checkout UPI & QR toggles
    document.getElementById('copyUpiBtn').addEventListener('click', () => copyText(getActiveStore().restaurant.upiId || '', 'UPI ID copied!'));
    document.getElementById('toggleUpiQrBtn').addEventListener('click', () => {
      const wrap = document.getElementById('upiQrWrap');
      document.getElementById('ownerQrWrap').style.display = 'none';
      const showing = wrap.style.display === 'block';
      wrap.style.display = showing ? 'none' : 'block';
      if (!showing) { renderUpiQr(getCartSummary().total); wrap.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
    });
    document.getElementById('showOwnerQrBtn').addEventListener('click', () => {
      const wrap = document.getElementById('ownerQrWrap');
      document.getElementById('upiQrWrap').style.display = 'none';
      const showing = wrap.style.display === 'block';
      wrap.style.display = showing ? 'none' : 'block';
      if (!showing) wrap.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });

    // Customer photo attachment
    document.getElementById('custPhotoInput').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        customerPhotoData = await compressImage(file, 600, 0.72);
        customerPhotoName = file.name;
        document.getElementById('custPhotoPreview').src = customerPhotoData;
        document.getElementById('custPhotoPreviewWrap').style.display = 'block';
        toast('Photo attached! Remember to drop it in WhatsApp chat too.');
      } catch (_) { toast('Could not read photo.'); }
    });
    document.getElementById('removeCustPhotoBtn').addEventListener('click', () => {
      customerPhotoData = '';
      customerPhotoName = '';
      document.getElementById('custPhotoPreviewWrap').style.display = 'none';
      document.getElementById('custPhotoInput').value = '';
    });

    document.getElementById('sendWhatsappOrderBtn').addEventListener('click', sendWhatsappOrder);

    // Review Booster
    document.querySelectorAll('#starPicker .star-btn').forEach((btn) => btn.addEventListener('click', () => selectStar(Number(btn.dataset.star))));
    document.getElementById('copyReviewUrlBtn').addEventListener('click', () => copyText(buildStoreUrl({ view: 'review' }), 'Smart Review link copied!'));

    // Standee Studio
    document.getElementById('standeeBaseUrl').value = defaultBaseUrl();
    ['standeePurpose', 'standeeTable', 'standeeBaseUrl', 'standeeHeadline', 'standeeCta', 'standeeWifiName', 'standeeWifiPass'].forEach((id) => {
      document.getElementById(id).addEventListener('input', () => {
        if (id === 'standeePurpose') {
          const p = document.getElementById('standeePurpose').value;
          if (p === 'review') {
            document.getElementById('standeeHeadline').value = 'Rate Your Experience';
            document.getElementById('standeeCta').value = 'Takes 15 seconds · We value your feedback';
          } else if (p === 'pay') {
            document.getElementById('standeeHeadline').value = 'Scan & Pay Directly';
            document.getElementById('standeeCta').value = 'GPay · PhonePe · Paytm · 0% Extra Fee';
          } else {
            document.getElementById('standeeHeadline').value = 'Scan to View Menu & Order';
            document.getElementById('standeeCta').value = 'No app download · Instant WhatsApp order';
          }
        }
        renderStandee();
      });
    });
    document.querySelectorAll('.theme-btn').forEach((btn) =>
      btn.addEventListener('click', () => {
        document.querySelectorAll('.theme-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        standeeTheme = btn.dataset.theme;
        renderStandee();
      })
    );
    document.getElementById('downloadStandeeBtn').addEventListener('click', downloadStandeePNG);
    document.getElementById('printStandeeBtn').addEventListener('click', () => {
      document.body.classList.remove('bulk-printing');
      window.print();
    });
    document.getElementById('printBulkSheetBtn').addEventListener('click', printBulkTableSheet);
    document.getElementById('copyStandeeUrlBtn').addEventListener('click', () => copyText(getStandeePayload(), 'QR payload copied!'));
    document.getElementById('ownerCopyLiveQrBtn').addEventListener('click', () => copyText(buildStoreUrl(), 'Live QR link copied!'));

    // Admin Profile Form + Logo/Hero uploads
    document.getElementById('cfgLogoFile').addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      document.getElementById('cfgLogoImg').value = await compressImage(f, 300, 0.85);
      toast('Logo ready! Click Save & Sync Restaurant Profile.');
    });
    document.getElementById('cfgHeroFile').addEventListener('change', async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      document.getElementById('cfgHeroImg').value = await compressImage(f, 1100, 0.78);
      toast('Hero banner ready! Click Save & Sync Restaurant Profile.');
    });

    document.getElementById('profileForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const store = getActiveStore();
      const r = store.restaurant;
      r.name = document.getElementById('cfgName').value.trim() || 'My Restaurant';
      r.slug = makeSlug(document.getElementById('cfgSlug').value || r.name);
      r.tagline = document.getElementById('cfgTagline').value.trim();
      r.cuisine = document.getElementById('cfgCuisine').value.trim() || 'Restaurant';
      r.accent = document.getElementById('cfgAccent').value || '#C2410C';
      r.whatsapp = document.getElementById('cfgWhatsapp').value.trim();
      r.hours = document.getElementById('cfgHours').value.trim();
      r.serviceMode = document.getElementById('cfgServiceMode').value || 'tables';
      r.offerText = document.getElementById('cfgOfferText').value.trim();
      r.discountPct = Math.max(0, Math.min(50, Number(document.getElementById('cfgDiscountPct').value) || 0));
      r.minOrder = Math.max(0, Number(document.getElementById('cfgMinOrder').value) || 0);
      r.address = document.getElementById('cfgAddress').value.trim();
      r.agencyCredit = document.getElementById('cfgAgency').value.trim();
      r.logoImg = document.getElementById('cfgLogoImg').value.trim();
      r.heroImg = document.getElementById('cfgHeroImg').value.trim();
      r.reviewUrl = document.getElementById('cfgReviewUrl').value.trim();
      await saveActiveStoreToCloud(false);
      syncBrowserUrlToStore();
      refreshAllViews();
    });

    // Smart GMB Auto-Converter
    document.getElementById('autoParseGmbBtn').addEventListener('click', () => {
      const raw = document.getElementById('gmbRawInput').value;
      const res = parseGmbLink(raw);
      const box = document.getElementById('gmbParseResult');
      box.style.display = 'block';
      box.className = `status-box ${res.ok ? 'ok' : 'warn'}`;
      box.textContent = res.ok ? `✅ ${res.note}` : `⚠️ ${res.note}`;
      if (res.ok) {
        const r = getActiveStore().restaurant;
        r.gmbRaw = raw.trim();
        r.reviewUrl = res.url;
        document.getElementById('cfgReviewUrl').value = res.url;
        document.getElementById('testGmbLinkBtn').href = res.url;
        saveActiveStoreToCloud(true);
        applyBranding();
        renderMiniReviewQR();
        toast('GMB Review link connected & synced live!');
      }
    });

    // Delete Store
    document.getElementById('deleteStoreBtn').addEventListener('click', async () => {
      if (appState.stores.length <= 1) {
        toast('Keep at least 1 restaurant active.');
        return;
      }
      const cur = getActiveStore();
      if (!confirm(`Permanently delete "${cur.restaurant.name}" from the cloud? This cannot be undone.`)) return;
      const pin = getUnlockedPin(cur.id);
      if (sbClient && pin) {
        const { error } = await sbClient.rpc('khanaqr_delete_store', { p_store_id: cur.id, p_pin: pin });
        if (error) { toast(`Could not delete: ${error.message}`); return; }
      }
      setUnlockedPin(cur.id, '');
      appState.stores = appState.stores.filter((s) => s.id !== cur.id);
      appState.activeStoreId = appState.stores[0].id;
      cart = {};
      saveLocalCacheOnly();
      syncBrowserUrlToStore();
      refreshAllViews();
      toast(`Deleted ${cur.restaurant.name}.`);
    });

    // Payment QR Upload + Auto-Capture Decoder
    async function runQrAutoScan(dataUrl) {
      const status = document.getElementById('qrScanStatus');
      status.style.display = 'block';
      status.className = 'status-box';
      status.textContent = '🔍 Scanning QR photo to auto-capture UPI ID...';
      const decoded = await decodeQrFromImageDataUrl(dataUrl);
      const parsed = parseUpiPayload(decoded);
      const r = getActiveStore().restaurant;

      if (parsed && parsed.upiId) {
        r.upiId = parsed.upiId;
        if (parsed.payeeName) r.payeeName = parsed.payeeName;
        if (parsed.mobile) r.upiMobile = parsed.mobile;
        document.getElementById('cfgUpi').value = r.upiId;
        document.getElementById('cfgPayeeName').value = r.payeeName || r.name;
        if (parsed.mobile) document.getElementById('cfgUpiMobile').value = parsed.mobile;
        saveActiveStoreToCloud(true);
        renderAdminPaymentPreview();
        renderCart();
        status.className = 'status-box ok';
        status.innerHTML = `✅ <b>Auto-captured &amp; synced!</b> UPI ID: <code>${esc(parsed.upiId)}</code>${parsed.payeeName ? ` · Name: <b>${esc(parsed.payeeName)}</b>` : ''}`;
        toast(`UPI ID synced: ${parsed.upiId}`);
      } else if (decoded) {
        status.className = 'status-box warn';
        status.innerHTML = `⚠️ QR decoded (<code>${esc(decoded.slice(0, 60))}</code>), but no UPI ID found. Enter your UPI ID or mobile on the right.`;
      } else {
        status.className = 'status-box warn';
        status.textContent = '📷 QR photo saved for customers! Auto-decode could not read this photo clearly — please also enter your mobile/UPI ID on the right for 1-tap payment links.';
      }
    }

    document.getElementById('payQrFileInput').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const dataUrl = await compressImage(file, 960, 0.88);
        getActiveStore().restaurant.paymentQrImg = dataUrl;
        saveActiveStoreToCloud(true);
        document.getElementById('uploadedPayQrWrap').style.display = 'block';
        document.getElementById('uploadedPayQrImg').src = dataUrl;
        renderCart();
        renderStandee();
        await runQrAutoScan(dataUrl);
      } catch (_) { toast('Could not process QR photo.'); }
      e.target.value = '';
    });

    document.getElementById('rescanPayQrBtn').addEventListener('click', () => {
      const img = getActiveStore().restaurant.paymentQrImg;
      if (img) runQrAutoScan(img);
    });
    document.getElementById('removePayQrBtn').addEventListener('click', () => {
      getActiveStore().restaurant.paymentQrImg = '';
      saveActiveStoreToCloud(true);
      document.getElementById('uploadedPayQrWrap').style.display = 'none';
      document.getElementById('qrScanStatus').style.display = 'none';
      renderCart();
      renderStandee();
      toast('Payment QR photo removed & synced.');
    });

    document.querySelectorAll('.app-chip').forEach((chip) => {
      chip.addEventListener('click', () => {
        document.querySelectorAll('.app-chip').forEach((c) => c.classList.remove('active'));
        chip.classList.add('active');
        const mob = extract10DigitMobile(document.getElementById('cfgUpiMobile').value || getActiveStore().restaurant.whatsapp);
        if (!mob) {
          toast('Enter your 10-digit mobile number first!');
          document.getElementById('cfgUpiMobile').focus();
          return;
        }
        document.getElementById('cfgUpiMobile').value = mob;
        document.getElementById('cfgUpi').value = `${mob}${chip.dataset.handle}`;
        renderAdminPaymentPreview();
      });
    });

    ['cfgUpi', 'cfgPayeeName', 'cfgUpiMobile'].forEach((id) => document.getElementById(id).addEventListener('input', renderAdminPaymentPreview));

    document.getElementById('savePaymentBtn').addEventListener('click', async () => {
      const r = getActiveStore().restaurant;
      r.upiMobile = extract10DigitMobile(document.getElementById('cfgUpiMobile').value);
      r.payeeName = document.getElementById('cfgPayeeName').value.trim() || r.name;
      r.upiId = document.getElementById('cfgUpi').value.trim();
      await saveActiveStoreToCloud(false);
      applyBranding();
      renderCart();
      renderStandee();
      renderAdminPaymentPreview();
    });

    // Menu Dish Form
    document.getElementById('clearItemFormBtn').addEventListener('click', clearItemForm);
    document.getElementById('itemFileInput').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        document.getElementById('itemImage').value = await compressImage(file, 700, 0.8);
        toast('Dish photo ready! Click Add/Update Dish.');
      } catch (_) { toast('Could not read dish image.'); }
    });

    document.getElementById('itemForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const store = getActiveStore();
      const editId = document.getElementById('itemId').value;
      const dishName = document.getElementById('itemName').value.trim();
      const dishCat = document.getElementById('itemCategory').value.trim() || 'Specials';
      const dishVeg = document.getElementById('itemVeg').value === 'veg';
      const dish = {
        id: editId || ('d' + Date.now()),
        name: dishName,
        price: Number(document.getElementById('itemPrice').value) || 0,
        category: dishCat,
        veg: dishVeg,
        desc: document.getElementById('itemDesc').value.trim(),
        image: document.getElementById('itemImage').value.trim() || autoMatchFoodPhoto(dishName, dishCat, dishVeg),
        bestseller: document.getElementById('itemBestseller').checked,
        inStock: document.getElementById('itemInStock').checked
      };
      if (editId) {
        const idx = store.items.findIndex((x) => x.id === editId);
        if (idx >= 0) store.items[idx] = dish;
      } else {
        store.items.unshift(dish);
      }

      const btn = document.getElementById('saveItemBtn');
      btn.disabled = true;
      btn.textContent = 'Syncing to live QR…';
      await saveActiveStoreToCloud(false);
      btn.disabled = false;

      clearItemForm();
      renderCategories();
      renderMenu();
      renderAdminItems();
      renderStandee();
      updateSeoSchema();
    });

    // Menu Card Photo Uploader + OCR
    document.getElementById('menuCardPhotoInput').addEventListener('change', async (e) => {
      const files = Array.from(e.target.files || []);
      if (!files.length) return;
      const store = getActiveStore();
      const rawJobs = [];
      for (const f of files) {
        try {
          const [thumbUrl, fullUrl] = await Promise.all([compressImage(f, 920, 0.72), readFileAsDataUrl(f)]);
          store.menuCardPhotos.push(thumbUrl);
          rawJobs.push({ fullUrl, name: f.name });
        } catch (_) {}
      }
      saveActiveStoreToCloud(true);
      applyBranding();
      renderAdminMenuCardThumbs();
      e.target.value = '';
      for (const job of rawJobs) await runMenuCardOcr(job.fullUrl, job.name);
    });

    const SAMPLE_MENU_TEXT = `STARTERS
Paneer Tikka - 260
Crispy Corn - 190
Chicken Lollipop ₹310
MAIN COURSE
Dal Makhani - 240
Butter Chicken ₹380
Paneer Butter Masala 290
BEVERAGES
Cold Coffee 150
Masala Chai 40`;

    document.getElementById('loadSampleMenuBtn').addEventListener('click', () => {
      document.getElementById('menuOcrStatus').style.display = 'block';
      handleExtractedDishes(parseMenuTextToDishes(SAMPLE_MENU_TEXT), SAMPLE_MENU_TEXT, 'sample menu');
    });
    document.getElementById('fillSampleTextBtn').addEventListener('click', () => {
      document.getElementById('pasteMenuInput').value = SAMPLE_MENU_TEXT;
      toast('Sample menu lines filled! Click Extract & Add Dishes.');
    });
    document.getElementById('reparseRawTextBtn').addEventListener('click', () => {
      document.getElementById('menuOcrStatus').style.display = 'block';
      handleExtractedDishes(parseMenuTextToDishes(document.getElementById('ocrRawTextArea').value), '', 'edited scan text');
    });

    document.getElementById('toggleOpenStatusBtn').addEventListener('click', async () => {
      const r = getActiveStore().restaurant;
      r.isOpen = r.isOpen === false;
      await saveActiveStoreToCloud(true);
      applyBranding();
      toast(r.isOpen ? '🟢 Shop marked OPEN LIVE!' : '🔴 Shop marked CLOSED LIVE!');
    });

    document.getElementById('autoPhotoSingleBtn').addEventListener('click', () => {
      const matched = autoMatchFoodPhoto(
        document.getElementById('itemName').value.trim(),
        document.getElementById('itemCategory').value.trim(),
        document.getElementById('itemVeg').value === 'veg'
      );
      document.getElementById('itemImage').value = matched;
      toast('Matching food photo selected! Click Add/Update Dish.');
    });

    document.getElementById('autoFillAllPhotosBtn').addEventListener('click', () => {
      const store = getActiveStore();
      let updated = 0;
      store.items.forEach((it) => {
        if (!it.image) { it.image = autoMatchFoodPhoto(it.name, it.category, it.veg); updated++; }
      });
      if (updated > 0) {
        saveActiveStoreToCloud(true);
        renderMenu();
        renderAdminItems();
        toast(`🪄 Assigned matching food photos to ${updated} dish(es) & synced!`);
      } else {
        toast('All dishes already have photos!');
      }
    });

    document.getElementById('sendQuickReviewBtn').addEventListener('click', () => {
      const mob = extract10DigitMobile(document.getElementById('quickReviewPhone').value);
      if (mob.length < 10) {
        toast('Enter a valid 10-digit customer WhatsApp number.');
        document.getElementById('quickReviewPhone').focus();
        return;
      }
      const r = getActiveStore().restaurant;
      const msg = `Hi! Thank you for visiting ${r.name} today 🙏\nWe'd love your quick feedback (takes 15 seconds): ${buildStoreUrl({ view: 'review' })}`;
      window.open(`https://wa.me/91${mob}?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
      toast('Opening WhatsApp to request a review!');
    });

    document.getElementById('exportCustomersCsvBtn').addEventListener('click', () => {
      if (!ownerCustomers.length) { toast('No customers saved yet.'); return; }
      const csv = ['Name,Phone,Orders,TotalSpent,LastOrder', ...ownerCustomers.map((c) => `"${(c.name || '').replace(/"/g, '""')}",${c.phone},${c.orders},${c.spent},${c.last_order_date}`)].join('\n');
      downloadBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `${makeSlug(getActiveStore().restaurant.name)}-customers.csv`);
      toast('Customers CSV exported!');
    });

    document.getElementById('clearAllItemsBtn').addEventListener('click', async () => {
      const store = getActiveStore();
      if (!store.items.length) return;
      if (!confirm(`Clear all ${store.items.length} menu items from ${store.restaurant.name}?`)) return;
      store.items = [];
      cart = {};
      await saveActiveStoreToCloud(true);
      renderCategories();
      renderMenu();
      renderCart();
      renderAdminItems();
      updateSeoSchema();
      toast('All menu items cleared & synced live.');
    });

    document.getElementById('togglePasteMenuBtn').addEventListener('click', () => {
      const w = document.getElementById('pasteMenuWrap');
      w.style.display = w.style.display === 'block' ? 'none' : 'block';
      if (w.style.display === 'block') document.getElementById('pasteMenuInput').focus();
    });

    document.getElementById('parsePastedMenuBtn').addEventListener('click', () => {
      const raw = document.getElementById('pasteMenuInput').value.trim();
      const status = document.getElementById('menuOcrStatus');
      status.style.display = 'block';
      if (!raw) {
        status.className = 'status-box warn';
        status.innerHTML = `⚠️ Paste menu lines first, or click <b>Fill Example Text</b>.`;
        document.getElementById('pasteMenuInput').focus();
        return;
      }
      handleExtractedDishes(parseMenuTextToDishes(raw), raw, 'pasted text');
    });

    document.getElementById('ocrSelectAllBtn').addEventListener('click', () => {
      const allChecked = ocrCandidates.every((d) => d.checked);
      ocrCandidates.forEach((d) => { d.checked = !allChecked; });
      document.querySelectorAll('#ocrDishList input[data-ocr-field="checked"]').forEach((cb) => { cb.checked = !allChecked; });
    });
    document.getElementById('ocrDismissBtn').addEventListener('click', () => {
      document.getElementById('ocrReviewPanel').style.display = 'none';
      ocrCandidates = [];
    });
    document.getElementById('ocrAddSelectedBtn').addEventListener('click', () => {
      const selected = ocrCandidates.filter((d) => d.checked && d.name && d.price > 0);
      if (!selected.length) { toast('Select at least 1 valid dish to add.'); return; }
      const added = addDishesDirectlyToMenu(selected);
      document.getElementById('ocrReviewPanel').style.display = 'none';
      document.getElementById('menuOcrStatus').className = 'status-box ok';
      document.getElementById('menuOcrStatus').textContent = `🎉 ${added} dishes added & synced live to ${getActiveStore().restaurant.name}!`;
      ocrCandidates = [];
    });

    document.getElementById('exportStandaloneBtn').addEventListener('click', exportStandaloneClientHtml);
    document.getElementById('exportConfigBtn').addEventListener('click', () => {
      downloadBlob(new Blob([JSON.stringify(appState, null, 2)], { type: 'application/json' }), 'khanaqr-backup.json');
      toast('Backup JSON exported!');
    });
    document.getElementById('importConfigInput').addEventListener('change', (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async () => {
        try {
          const parsed = JSON.parse(String(reader.result));
          if (parsed && parsed.restaurant && Array.isArray(parsed.items)) {
            const cur = getActiveStore();
            cur.restaurant = Object.assign({}, cur.restaurant, parsed.restaurant, { slug: cur.restaurant.slug || cur.id });
            cur.items = parsed.items;
            cur.menuCardPhotos = Array.isArray(parsed.menuCardPhotos) ? parsed.menuCardPhotos : [];
            await saveActiveStoreToCloud(false);
            refreshAllViews();
          } else if (parsed && Array.isArray(parsed.stores) && parsed.stores.length) {
            const match = parsed.stores.find((s) => s.id === appState.activeStoreId) || parsed.stores[0];
            const cur = getActiveStore();
            cur.restaurant = Object.assign({}, cur.restaurant, match.restaurant, { slug: cur.restaurant.slug || cur.id });
            cur.items = Array.isArray(match.items) ? match.items : [];
            cur.menuCardPhotos = Array.isArray(match.menuCardPhotos) ? match.menuCardPhotos : [];
            await saveActiveStoreToCloud(false);
            refreshAllViews();
          } else {
            throw new Error('Invalid');
          }
        } catch (_) { toast('Invalid JSON file.'); }
      };
      reader.readAsText(file);
      e.target.value = '';
    });
  }

  /* ---------------- Init ---------------- */
  initTheme();
  bindEvents();
  applyUrlParams();
  refreshAllViews();
  initCloudBackend();
})();
