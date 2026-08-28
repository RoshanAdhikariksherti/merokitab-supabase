// ════════════════════════════════════
// MERO KITAB - API Client & App Engine
// Connects ui.html to real backend APIs
// SECURITY NOTE: This web client stores JWT in localStorage (XSS-accessible).
// For production web, prefer httpOnly + secure + sameSite=strict cookies set by server
// (see server/index.ts cookie notes) and avoid storing PII in localStorage.
// Tokens here are not encrypted — ensure CSP and XSS mitigations are active.
// ════════════════════════════════════

const API_BASE = window.location.origin + '/api';
let AUTH_TOKEN = localStorage.getItem('mk_token') || '';

// ════════════════════════════════════
//  HTTP HELPERS
// ════════════════════════════════════
async function api(endpoint, options = {}) {
    const url = API_BASE + endpoint;
    const headers = { ...options.headers };
    if (AUTH_TOKEN) headers['Authorization'] = 'Bearer ' + AUTH_TOKEN;
    if (!(options.body instanceof FormData)) headers['Content-Type'] = 'application/json';

    try {
        const resp = await fetch(url, {
            ...options,
            headers,
            body: options.body instanceof FormData ? options.body : (options.body ? JSON.stringify(options.body) : undefined),
        });
        const data = await resp.json();
        if (!resp.ok) throw new Error(data.error || 'Request failed');
        return data;
    } catch (err) {
        console.error(`API ${endpoint}:`, err);
        throw err;
    }
}

function apiGet(endpoint) { return api(endpoint); }
function apiPost(endpoint, body) { return api(endpoint, { method: 'POST', body }); }
function apiPut(endpoint, body) { return api(endpoint, { method: 'PUT', body }); }
function apiDelete(endpoint) { return api(endpoint, { method: 'DELETE' }); }

function apiUpload(endpoint, formData) {
    return api(endpoint, { method: 'POST', body: formData, headers: {} });
}

// ════════════════════════════════════
//  AUTH API
// ════════════════════════════════════
const AuthAPI = {
    async login(email, password) {
        const data = await apiPost('/auth/login', { email, password });
        AUTH_TOKEN = data.token;
        localStorage.setItem('mk_token', data.token);
        localStorage.setItem('mk_logged', '1');
        localStorage.setItem('mk_user', JSON.stringify(data.user));
        return data;
    },

    async signup(name, email, password) {
        const data = await apiPost('/auth/signup', { name, email, password });
        AUTH_TOKEN = data.token;
        localStorage.setItem('mk_token', data.token);
        localStorage.setItem('mk_logged', '1');
        localStorage.setItem('mk_user', JSON.stringify(data.user));
        return data;
    },

    async socialLogin(provider, email, name) {
        const data = await apiPost('/auth/social', { provider, email, name });
        AUTH_TOKEN = data.token;
        localStorage.setItem('mk_token', data.token);
        localStorage.setItem('mk_logged', '1');
        localStorage.setItem('mk_user', JSON.stringify(data.user));
        return data;
    },

    async getMe() {
        return await apiGet('/auth/me');
    },

    async updateProfile(profileData) {
        return await apiPut('/auth/profile', profileData);
    },

    async changePassword(oldPassword, newPassword) {
        return await apiPut('/auth/password', { oldPassword, newPassword });
    },

    async uploadAvatar(file) {
        const fd = new FormData();
        fd.append('avatar', file);
        return await apiUpload('/auth/avatar', fd);
    },

    async deleteAccount() {
        await apiDelete('/auth/account');
        this.logout();
    },

    logout() {
        AUTH_TOKEN = '';
        localStorage.removeItem('mk_token');
        localStorage.removeItem('mk_logged');
        localStorage.removeItem('mk_user');
    },

    isLoggedIn() {
        return !!AUTH_TOKEN && !!localStorage.getItem('mk_logged');
    },

    getStoredUser() {
        try { return JSON.parse(localStorage.getItem('mk_user') || '{}'); } catch { return {}; }
    }
};

// ════════════════════════════════════
//  BOOKS API
// ════════════════════════════════════
const BooksAPI = {
    async getAll(params = {}) {
        const qs = new URLSearchParams(params).toString();
        return await apiGet('/books?' + qs);
    },

    async getById(id) {
        return await apiGet('/books/' + id);
    },

    async create(bookData, imageFile) {
        const fd = new FormData();
        Object.keys(bookData).forEach(k => fd.append(k, bookData[k]));
        if (imageFile) fd.append('image', imageFile);
        return await apiUpload('/books', fd);
    },

    async detectImage(imageFile) {
        const fd = new FormData();
        fd.append('image', imageFile);
        return await apiUpload('/books/detect', fd);
    },

    async update(id, data) {
        return await apiPut('/books/' + id, data);
    }
};

// ════════════════════════════════════
//  CART API
// ════════════════════════════════════
const CartAPI = {
    async get() { return await apiGet('/cart'); },
    async add(bookId) { return await apiPost('/cart', { bookId }); },
    async remove(bookId) { return await apiDelete('/cart/' + bookId); },
    async clear() { return await apiDelete('/cart'); },
    async updateQty(bookId, quantity) { return await apiPut('/cart/' + bookId, { quantity }); },
};

// ════════════════════════════════════
//  FAVORITES API
// ════════════════════════════════════
const FavAPI = {
    async getAll() { return await apiGet('/favorites'); },
    async add(bookId) { return await apiPost('/favorites/' + bookId); },
    async remove(bookId) { return await apiDelete('/favorites/' + bookId); },
};

// ════════════════════════════════════
//  ORDERS API
// ════════════════════════════════════
const OrdersAPI = {
    async create(paymentMethod, deliveryAddress) {
        return await apiPost('/orders', { paymentMethod, deliveryAddress });
    },
    async getAll(type = 'bought', status = 'all') {
        return await apiGet(`/orders?type=${type}&status=${status}`);
    },
    async getById(id) { return await apiGet('/orders/' + id); },
};

// ════════════════════════════════════
//  CHAT API
// ════════════════════════════════════
const ChatAPI = {
    async getAll() { return await apiGet('/chats'); },
    async getMessages(chatId) { return await apiGet(`/chats/${chatId}/messages`); },
    async createChat(recipientId, bookId, message) {
        return await apiPost('/chats', { recipientId, bookId, message });
    },
    async sendMessage(chatId, content, type = 'text') {
        return await apiPost(`/chats/${chatId}/messages`, { content, type });
    },
};

// ════════════════════════════════════
//  WALLET API
// ════════════════════════════════════
const WalletAPI = {
    async get() { return await apiGet('/wallet'); },
    async withdraw(amount, method = 'esewa') {
        return await apiPost('/wallet/withdraw', { amount, method });
    },
};

// ════════════════════════════════════
//  OTHER APIs
// ════════════════════════════════════
const ReviewsAPI = {
    async submit(data) { return await apiPost('/reviews', data); },
    async getForUser(userId) { return await apiGet('/reviews/' + userId); },
};

const NotifAPI = {
    async getAll() { return await apiGet('/notifications'); },
    async markAllRead() { return await apiPut('/notifications/read-all'); },
};

const SellersAPI = {
    async getAll(sort = 'rating') { return await apiGet('/sellers?sort=' + sort); },
    async getById(id) { return await apiGet('/sellers/' + id); },
};

const ReportsAPI = {
    async submit(data) { return await apiPost('/reports', data); },
};

const BadgesAPI = {
    async getAll() { return await apiGet('/badges'); },
};

const MyBooksAPI = {
    async getAll(status = 'all') { return await apiGet('/my-books?status=' + status); },
};

const StatsAPI = {
    async get() { return await apiGet('/stats'); },
};

const LocationAPI = {
    async update(latitude, longitude, locationName) {
        return await apiPut('/location', { latitude, longitude, locationName });
    },
};

// ════════════════════════════════════
//  WEBSOCKET CONNECTION
// ════════════════════════════════════
let ws = null;
let wsReconnectTimer = null;

function connectWebSocket() {
    if (!AUTH_TOKEN) return;
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${proto}//${window.location.host}/ws?token=${AUTH_TOKEN}`;

    try {
        ws = new WebSocket(wsUrl);
        ws.onopen = () => {};
        ws.onclose = () => {
            wsReconnectTimer = setTimeout(connectWebSocket, 5000);
        };
        ws.onmessage = (event) => {
            try {
                const data = JSON.parse(event.data);
                handleWsEvent(data);
            } catch { }
        };
    } catch (e) {
        console.error('WebSocket error:', e);
    }
}

function handleWsEvent(data) {
    if (data.type === 'new_message') {
        // Update chat UI if currently viewing this chat
        if (typeof state !== 'undefined' && state.currentChat && state.currentChat.id === data.chatId) {
            appendMessage(data.message);
        }
        // Update unread badge
        updateChatBadge();
        showToast(`💬 ${data.message.sender_name}: ${data.message.content.substring(0, 40)}`);
    }
}

function appendMessage(msg) {
    const el = document.getElementById('chat-messages');
    if (!el) return;
    const div = document.createElement('div');
    div.className = 'msg msg-in';
    div.innerHTML = `<div class="mbub">${msg.content}</div><div class="mtime">${formatTime(msg.created_at)}</div>`;
    el.appendChild(div);
    el.scrollTop = el.scrollHeight;
}

function updateChatBadge() {
    if (!AuthAPI.isLoggedIn()) return;
    ChatAPI.getAll().then(data => {
        const totalUnread = data.chats.reduce((s, c) => s + (c.unread_count || 0), 0);
        const dot = document.getElementById('chat-dot');
        if (dot) {
            dot.textContent = totalUnread || '';
            dot.style.display = totalUnread ? 'inline-block' : 'none';
        }
    }).catch(() => { });
}

function formatTime(dateStr) {
    if (!dateStr) return '';
    const d = new Date(dateStr);
    const now = new Date();
    const diffDays = Math.floor((now.getTime() - d.getTime()) / 86400000);
    if (diffDays === 0) return d.getHours() + ':' + ('0' + d.getMinutes()).slice(-2);
    if (diffDays === 1) return 'Yesterday';
    if (diffDays < 7) return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getDay()];
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function formatDate(dateStr) {
    if (!dateStr) return '';
    return new Date(dateStr).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

// ════════════════════════════════════
//  INIT ON LOAD
// ════════════════════════════════════
document.addEventListener('DOMContentLoaded', () => {
    if (AuthAPI.isLoggedIn()) {
        connectWebSocket();
    }
});
