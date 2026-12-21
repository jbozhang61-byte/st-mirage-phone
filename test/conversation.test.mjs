import test from 'node:test';
import assert from 'node:assert/strict';
import { SOCIAL } from '../src/social.js';
import { normalizeData } from '../src/state.js';

test('Instagram posts in different batches have distinct comment and image keys', async () => {
    const input = JSON.stringify({ posts: [{ author: '甲', caption: '街角' }, { author: '乙', caption: '海边' }] });
    const first = SOCIAL.instagram.parse(input);
    await new Promise(resolve => setTimeout(resolve, 5));
    const second = SOCIAL.instagram.parse(input);
    assert.equal(new Set([...first, ...second].map(post => post.id)).size, 4);
    assert.equal(second[1].text, '海边');
});

test('pins, reactions, photo references and personal stories survive reload', () => {
    const data = {
        feeds: {
            discord: { servers: [{ channels: [{ messages: [{ author: '甲', pinned: true }] }] }], at: 1 },
            telegram: { chats: [{ messages: [{ text: '新内容', edited: true, reaction: '👍', pinned: true }] }], at: 2 },
        },
        socialStories: { instagram: [{ text: '今天', ts: 1 }], instagramPosts: [{ id: 'local', photoId: 'photo' }] },
    };
    const result = normalizeData(JSON.parse(JSON.stringify(data)));
    assert.deepEqual(result.feeds, data.feeds);
    assert.deepEqual(result.socialStories, data.socialStories);
});
