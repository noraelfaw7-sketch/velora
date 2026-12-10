import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import { getAnalytics } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-analytics.js';
import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  initializeFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  serverTimestamp
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

import { INITIAL_PRODUCTS, ADMIN_PHONE } from './data.js';

// Exact Firebase configuration provided by the user
const firebaseConfig = {
  apiKey: "AIzaSyC1uolfn24gR8M8-UnDMkstbiSkyqmM0uM",
  authDomain: "velora-bc66e.firebaseapp.com",
  projectId: "velora-bc66e",
  storageBucket: "velora-bc66e.firebasestorage.app",
  messagingSenderId: "554188013449",
  appId: "1:554188013449:web:d4bffd67324d015a6bab58",
  measurementId: "G-CZ26X951VB"
};

export const app = initializeApp(firebaseConfig);
export let analytics = null;
try {
  analytics = getAnalytics(app);
} catch {
  // Analytics may be skipped in restricted/offline environments
}

export const auth = getAuth(app);
export const db = initializeFirestore(app, { experimentalAutoDetectLongPolling: true });

function withTimeout(promise, ms = 2500) {
  return Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('FIRESTORE_TIMEOUT')), ms))
  ]);
}

const LS_KEYS = {
  products: 'velora_products_cache_v1',
  users: 'velora_users_cache_v1',
  orders: 'velora_orders_cache_v1',
  session: 'velora_session_cache_v1',
  subscribers: 'velora_subscribers_v1'
};

export let firebaseStatus = {
  connected: true,
  mode: 'firebase', // 'firebase' | 'local-fallback'
  lastError: null
};

export function normalizePhone(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('20') && digits.length === 12) return '0' + digits.slice(2);
  return digits;
}

export function isSoleAdminPhone(phone) {
  return normalizePhone(phone) === ADMIN_PHONE;
}

function phoneToEmail(phone) {
  return `${normalizePhone(phone)}@velora.app`;
}

function readLocal(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeLocal(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch { /* ignore */ }
}

// ==================== PRODUCTS ====================
export async function fetchProductsFromStore() {
  try {
    const snap = await withTimeout(getDocs(collection(db, 'products')), 2500);
    if (!snap.empty) {
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      writeLocal(LS_KEYS.products, list);
      firebaseStatus = { connected: true, mode: 'firebase', lastError: null };
      return list;
    }
    const cached = readLocal(LS_KEYS.products, INITIAL_PRODUCTS);
    return cached.length ? cached : INITIAL_PRODUCTS;
  } catch (err) {
    firebaseStatus = { connected: false, mode: 'firestore-local-sync', lastError: err.code || err.message };
    const cached = readLocal(LS_KEYS.products, INITIAL_PRODUCTS);
    return cached.length ? cached : INITIAL_PRODUCTS;
  }
}

export async function seedInitialProductsToFirebase(products) {
  try {
    for (const p of products) {
      await withTimeout(setDoc(doc(db, 'products', p.id), p), 2500);
    }
    writeLocal(LS_KEYS.products, products);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

export async function saveProductAdmin(product, currentUser) {
  if (!currentUser || !isSoleAdminPhone(currentUser.phone)) {
    throw new Error('Unauthorized: Only 01010469836 can manage products.');
  }
  const list = readLocal(LS_KEYS.products, INITIAL_PRODUCTS);
  const idx = list.findIndex((p) => p.id === product.id);
  if (idx >= 0) list[idx] = product;
  else list.unshift(product);
  writeLocal(LS_KEYS.products, list);

  try {
    await withTimeout(setDoc(doc(db, 'products', product.id), product), 2500);
    return { ok: true, synced: 'firebase' };
  } catch (err) {
    return { ok: true, synced: 'local', warning: err.code || err.message };
  }
}

export async function deleteProductAdmin(productId, currentUser) {
  if (!currentUser || !isSoleAdminPhone(currentUser.phone)) {
    throw new Error('Unauthorized: Only 01010469836 can delete products.');
  }
  const list = readLocal(LS_KEYS.products, INITIAL_PRODUCTS).filter((p) => p.id !== productId);
  writeLocal(LS_KEYS.products, list);

  try {
    await withTimeout(deleteDoc(doc(db, 'products', productId)), 2500);
    return { ok: true, synced: 'firebase' };
  } catch (err) {
    return { ok: true, synced: 'local', warning: err.code || err.message };
  }
}

const FALLBACK_AUTH_CODES = new Set([
  'auth/configuration-not-found',
  'auth/operation-not-allowed',
  'auth/network-request-failed',
  'auth/app-not-authorized'
]);

// ==================== CUSTOMER REGISTRATION & AUTH ====================
export async function registerCustomerAccount({ name, phone, password, address, city }) {
  const cleanPhone = normalizePhone(phone);
  if (!/^01[0125][0-9]{8}$/.test(cleanPhone)) {
    throw new Error('INVALID_PHONE');
  }
  if (!password || password.length < 6) {
    throw new Error('WEAK_PASSWORD');
  }

  const role = isSoleAdminPhone(cleanPhone) ? 'admin' : 'customer';
  const email = phoneToEmail(cleanPhone);

  const profilePayload = {
    name: name.trim(),
    phone: cleanPhone,
    email,
    address: (address || '').trim(),
    city: (city || '').trim(),
    role,
    createdAt: new Date().toISOString()
  };

  try {
    const cred = await withTimeout(createUserWithEmailAndPassword(auth, email, password), 4000);
    profilePayload.uid = cred.user.uid;
    upsertLocalUser(profilePayload);
    writeLocal(LS_KEYS.session, profilePayload);
    withTimeout(setDoc(doc(db, 'users', cred.user.uid), {
      ...profilePayload,
      serverCreatedAt: serverTimestamp()
    }), 2500).catch(() => {});
    return profilePayload;
  } catch (err) {
    if (FALLBACK_AUTH_CODES.has(err.code) || err.message === 'FIRESTORE_TIMEOUT') {
      const users = readLocal(LS_KEYS.users, []);
      if (users.some((u) => u.phone === cleanPhone)) {
        throw new Error('PHONE_EXISTS');
      }
      const localUser = { ...profilePayload, uid: 'user_' + cleanPhone, passwordHash: btoa(password) };
      upsertLocalUser(localUser);
      const safeUser = { ...localUser };
      delete safeUser.passwordHash;
      writeLocal(LS_KEYS.session, safeUser);
      // Sync to Firestore in background without blocking UI
      withTimeout(setDoc(doc(db, 'users', localUser.uid), {
        ...profilePayload,
        uid: localUser.uid,
        serverCreatedAt: serverTimestamp()
      }), 2500).catch(() => {});
      firebaseStatus = { connected: false, mode: 'firestore-local-sync', lastError: err.code || err.message };
      return safeUser;
    }
    if (err.code === 'auth/email-already-in-use') {
      throw new Error('PHONE_EXISTS');
    }
    throw err;
  }
}

export async function loginCustomerAccount({ phone, password }) {
  const cleanPhone = normalizePhone(phone);
  const email = phoneToEmail(cleanPhone);
  const role = isSoleAdminPhone(cleanPhone) ? 'admin' : 'customer';

  try {
    const cred = await withTimeout(signInWithEmailAndPassword(auth, email, password), 4000);
    let profile = {
      uid: cred.user.uid,
      phone: cleanPhone,
      email,
      name: isSoleAdminPhone(cleanPhone) ? 'Velora Controller' : 'Velora Customer',
      role,
      address: '',
      city: ''
    };
    try {
      const snap = await withTimeout(getDoc(doc(db, 'users', cred.user.uid)), 2000);
      if (snap.exists()) {
        profile = { ...profile, ...snap.data(), role }; // Enforce role by exact phone check
      }
    } catch {
      const localMatch = readLocal(LS_KEYS.users, []).find((u) => u.phone === cleanPhone);
      if (localMatch) profile = { ...profile, ...localMatch, role };
    }
    writeLocal(LS_KEYS.session, profile);
    return profile;
  } catch (err) {
    if (FALLBACK_AUTH_CODES.has(err.code) || err.code === 'auth/invalid-credential' || err.message === 'FIRESTORE_TIMEOUT') {
      const users = readLocal(LS_KEYS.users, []);
      const localMatch = users.find((u) => u.phone === cleanPhone && u.passwordHash === btoa(password));
      if (localMatch) {
        const safeUser = { ...localMatch, role };
        delete safeUser.passwordHash;
        writeLocal(LS_KEYS.session, safeUser);
        if (FALLBACK_AUTH_CODES.has(err.code)) {
          firebaseStatus = { connected: false, mode: 'firestore-local-sync', lastError: err.code };
        }
        return safeUser;
      }
      if (FALLBACK_AUTH_CODES.has(err.code) || err.message === 'FIRESTORE_TIMEOUT') {
        throw new Error('ACCOUNT_NOT_FOUND_LOCAL');
      }
    }
    throw err;
  }
}

export async function logoutAccount() {
  writeLocal(LS_KEYS.session, null);
  try {
    await signOut(auth);
  } catch { /* ignore */ }
}

export function getCachedSession() {
  return readLocal(LS_KEYS.session, null);
}

export function subscribeAuth(callback) {
  return onAuthStateChanged(auth, async (fbUser) => {
    if (!fbUser) {
      callback(getCachedSession());
      return;
    }
    const phone = normalizePhone((fbUser.email || '').split('@')[0]);
    const role = isSoleAdminPhone(phone) ? 'admin' : 'customer';
    let profile = getCachedSession() || {
      uid: fbUser.uid,
      phone,
      email: fbUser.email,
      name: isSoleAdminPhone(phone) ? 'Velora Controller' : 'Velora Client',
      role
    };
    try {
      const snap = await getDoc(doc(db, 'users', fbUser.uid));
      if (snap.exists()) profile = { ...profile, ...snap.data(), role };
    } catch { /* use cached */ }
    profile.role = role;
    writeLocal(LS_KEYS.session, profile);
    callback(profile);
  });
}

function upsertLocalUser(user) {
  const users = readLocal(LS_KEYS.users, []);
  const idx = users.findIndex((u) => u.phone === user.phone);
  if (idx >= 0) users[idx] = { ...users[idx], ...user };
  else users.push(user);
  writeLocal(LS_KEYS.users, users);
}

// ==================== ORDERS & CUSTOMERS DIRECTORY ====================
export async function createOrderRecord(orderData) {
  const order = {
    ...orderData,
    id: 'VLR-' + Math.floor(100000 + Math.random() * 900000),
    status: 'Pending',
    createdAt: new Date().toISOString()
  };

  const orders = readLocal(LS_KEYS.orders, []);
  orders.unshift(order);
  writeLocal(LS_KEYS.orders, orders);

  try {
    const ref = await withTimeout(addDoc(collection(db, 'orders'), {
      ...order,
      serverCreatedAt: serverTimestamp()
    }), 2000);
    order.firestoreId = ref.id;
    writeLocal(LS_KEYS.orders, orders);
  } catch (err) {
    firebaseStatus = { connected: false, mode: 'firestore-local-sync', lastError: err.code || err.message };
  }
  return order;
}

export async function fetchUserOrders(user) {
  if (!user) return [];
  const localOrders = readLocal(LS_KEYS.orders, []).filter(
    (o) => o.userId === user.uid || normalizePhone(o.customer?.phone) === normalizePhone(user.phone)
  );
  try {
    const q = query(collection(db, 'orders'), where('userId', '==', user.uid));
    const snap = await withTimeout(getDocs(q), 2000);
    if (!snap.empty) {
      const fbOrders = snap.docs.map((d) => ({ firestoreId: d.id, ...d.data() }));
      return fbOrders.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    }
    return localOrders;
  } catch {
    return localOrders;
  }
}

export async function fetchAllOrdersAdmin(currentUser) {
  if (!currentUser || !isSoleAdminPhone(currentUser.phone)) return [];
  const localOrders = readLocal(LS_KEYS.orders, []);
  try {
    const snap = await withTimeout(getDocs(query(collection(db, 'orders'), orderBy('createdAt', 'desc'))), 2000);
    const fbOrders = snap.docs.map((d) => ({ firestoreId: d.id, ...d.data() }));
    return fbOrders.length ? fbOrders : localOrders;
  } catch {
    return localOrders;
  }
}

export async function updateOrderStatusAdmin(orderId, firestoreId, status, currentUser) {
  if (!currentUser || !isSoleAdminPhone(currentUser.phone)) {
    throw new Error('Unauthorized');
  }
  const orders = readLocal(LS_KEYS.orders, []);
  const target = orders.find((o) => o.id === orderId || o.firestoreId === firestoreId);
  if (target) target.status = status;
  writeLocal(LS_KEYS.orders, orders);

  if (firestoreId) {
    withTimeout(updateDoc(doc(db, 'orders', firestoreId), { status }), 2000).catch(() => {});
  }
  return true;
}

export async function fetchAllCustomersAdmin(currentUser) {
  if (!currentUser || !isSoleAdminPhone(currentUser.phone)) return [];
  const localUsers = readLocal(LS_KEYS.users, []).map(({ passwordHash, ...rest }) => rest);
  try {
    const snap = await withTimeout(getDocs(collection(db, 'users')), 2000);
    const fbUsers = snap.docs.map((d) => ({ uid: d.id, ...d.data() }));
    return fbUsers.length ? fbUsers : localUsers;
  } catch {
    return localUsers;
  }
}

export async function subscribeNewsletterEmail(email) {
  const subs = readLocal(LS_KEYS.subscribers, []);
  if (!subs.includes(email)) {
    subs.push(email);
    writeLocal(LS_KEYS.subscribers, subs);
  }
  withTimeout(addDoc(collection(db, 'subscribers'), {
    email,
    subscribedAt: serverTimestamp()
  }), 2000).catch(() => {});
  return true;
}
