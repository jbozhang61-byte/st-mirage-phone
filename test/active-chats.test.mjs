import test from 'node:test';
import assert from 'node:assert/strict';
import { speakers } from '../src/apps/discussion.js';
import { normalizeData } from '../src/state.js';

test('large groups rotate speakers and prioritize mentions', () => {
    const g = {name:'街坊',members:50,memberList:['甲','乙','我']};
    const first = speakers(g, [], [], '我');
    const history = first.map(name => ({name,text:'你好'}));
    const next = speakers(g, history, [], '我', 7);
    assert.equal(new Set(first).size, 7);
    assert.ok(next.every(name => !first.includes(name) && name !== '我'));
    assert.equal(speakers(g, [...history,{mine:true,text:'@甲 你呢'}], [], '我')[0], '甲');
});

test('small groups respect capacity', () => {
    assert.equal(speakers({members:3},[],[],'我').length,2);
});

test('reels, direct inbox and channel posts persist separately', () => {
    const studio={threads:[{name:'甲',messages:[{text:'早'}]}],reels:[{clip:true,id:'r1'}]};
    const channels=[{id:'c1',joined:true,posts:[{text:'早报',pin:true}]}];
    const saved=normalizeData(JSON.parse(JSON.stringify({socialStories:{studio},feeds:{telegram:{channels,chats:[]}}})));
    assert.deepEqual(saved.socialStories.studio,studio);
    assert.deepEqual(saved.feeds.telegram.channels,channels);
    assert.equal(saved.threads.length,0);
});
