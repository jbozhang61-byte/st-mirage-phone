import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeData } from '../src/state.js';

test('store apps retain independent state through JSON and normalization', () => {
    const sample = {
        appsData: { calendar: { items: [{ title: '约会', date: '2027-01-01' }] } },
        aiApps: { claude: { messages: [{ role: 'user', text: '你好' }] } },
        shopping: { jd: { cart: [{ qty: 2 }], orders: [] } },
        webRecents: { wiki: ['旧城'] },
        books: { b1: { title: '夜航' } },
    };
    const restored = normalizeData(JSON.parse(JSON.stringify(normalizeData(sample))));
    for (const [key, value] of Object.entries(sample)) assert.deepEqual(restored[key], value);
});

test('feed actions survive reopening across list and object feeds', () => {
    const feeds = {
        instagram: { items: [{ favorited: true }], at: 1 },
        telegram: { chats: [{ archived: true, pinned: true }], at: 2 },
        spotify: { tracks: [{ liked: true }], at: 3 },
        gmail: { emails: [{ starred: true }], at: 4 },
    };
    assert.deepEqual(normalizeData({ feeds }).feeds, feeds);
});
