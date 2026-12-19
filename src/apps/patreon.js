/** Patreon：发现创作者、加入会员、解锁会员内容。 */
import { h, icon, avatar, sheet, toast } from '../render.js';
import { getCast, getData, saveNow } from '../store.js';
import { generatePatreonPosts, friendlyError } from '../ai.js';
import { createComments } from './comments.js';

const TIERS = [
    { name: '围观', price: 6, perks: ['每周公开通讯', '评论区优先回复'] },
    { name: '会员', price: 28, perks: ['全部会员限定帖', '每月幕后手记', '新作品提前 48 小时'] },
    { name: '赞助人', price: 98, perks: ['包含全部会员权益', '每月一次语音 / 问答', '片尾感谢名单'] },
];

const FALLBACK_CREATORS = [
    { name: '旧城电台', role: '独立播客', blurb: '深夜的声音节目，讲旧城的人和事。每一期都在这里和你聊背后的故事。' },
    { name: '夜航手作所', role: '手作工坊', blurb: '做点慢的东西：陶、木头和能用手摸到的心意。' },
    { name: '半格胶片', role: '摄影', blurb: '用一卷胶片换一个黄昏。这里会放一些没公开发表的底片。' },
    { name: '晚风插画', role: '插画师', blurb: '画夜里还亮着灯的地方，也画正在看画的你。' },
    { name: '巷口旧书店', role: '书店主理人', blurb: '旧书店的日常、书页里的批注，以及楼上那只常来蹭空调的猫。' },
    { name: '阿澄的厨房', role: '家常料理', blurb: '下班后认真做一顿饭。会写配方，也会写翻车的那些天。' },
];

const TIER_LABEL = { public: '公开', member: '会员限定', top: '赞助人限定' };

function tierLevel(tier) {
    return tier === 'top' ? 2 : tier === 'member' ? 1 : 0;
}

function seedPosts(creator) {
    const n = creator.name;
    return [
        { id: n + '/welcome', tier: 'public', title: '先介绍一下最近在忙的事', text: (creator.blurb || '在这里更新日常和幕后。') + '\n\n以后我就在这里更新进度了。公开的内容大家都能看到，更完整的幕后会放进会员动态里。', time: '2小时前', likes: 42 + n.length, comments: 6 },
        { id: n + '/member-1', tier: 'member', title: '会员限定 · 这周没公开的那一版', text: '把没发出去的那一版放在这里了。\n\n这一版还留着一些毛边，但有些地方反而比最终版更真。谢谢你愿意看到这里。', time: '昨天', likes: 86, comments: 12 },
        { id: n + '/top-1', tier: 'top', title: '赞助人专属 · 幕后手记', text: '这一篇只在赞助人里分享：\n\n记下一些失败过的尝试、改了很多遍的过程，还有下一期想做的事。有想看的，就在评论里告诉我。', time: '3天前', likes: 23, comments: 4 },
        { id: n + '/public-2', tier: 'public', title: '一些小更新', text: '最近在理接下来的计划，会慢慢把新东西放出来。今天先把这一条记下来。', time: '上周', likes: 18, comments: 1 },
    ];
}

function buildCreators() {
    const cast = getCast();
    if (cast.length) {
        return cast.slice(0, 8).map((person, i) => ({
            name: person.name,
            role: person.role || person.relation || '创作者',
            blurb: String(person.desc || '在这里更新日常、幕后和一些没有公开发表的东西。').slice(0, 160),
            cover: i % 6,
            fans: 180 + ((person.name.length * 73 + i * 41) % 900),
        }));
    }
    return FALLBACK_CREATORS.map((c, i) => ({ ...c, cover: i % 6, fans: 240 + c.name.length * 37 + i * 53 }));
}

function ensurePatreon() {
    const d = getData();
    if (!d.patreon || typeof d.patreon !== 'object') d.patreon = {};
    const pt = d.patreon;
    if (!pt.subs || typeof pt.subs !== 'object') pt.subs = {};
    if (!pt.posts || typeof pt.posts !== 'object') pt.posts = {};
    if (!Array.isArray(pt.saved)) pt.saved = [];
    if (!Array.isArray(pt.creators) || !pt.creators.length) pt.creators = buildCreators();
    pt.creators.forEach((c, i) => {
        if (!Number.isFinite(Number(c.cover))) c.cover = i % 6;
        if (!Number.isFinite(Number(c.fans))) c.fans = 240 + (c.name || '').length * 37 + i * 53;
        if (!pt.posts[c.name] || !pt.posts[c.name].length) pt.posts[c.name] = seedPosts(c);
    });
    // 老版订阅是 { tier: '会员' } 字符串；新版统一成 level 0/1/2。
    for (const name of Object.keys(pt.subs)) {
        const s = pt.subs[name];
        if (!s || typeof s !== 'object') { delete pt.subs[name]; continue; }
        if (!Number.isFinite(Number(s.level))) {
            const found = TIERS.findIndex(t => t.name === s.tier || t.name === s.name);
            s.level = found < 0 ? 0 : found;
            s.name = TIERS[s.level].name;
            s.price = TIERS[s.level].price;
        }
    }
    return pt;
}

export function mountPatreon(host, { nav }) {
    nav.setChrome?.('light');
    let pt = ensurePatreon();
    let tab = 'discover';
    let query = '';

    const el = h('div', { class: 'mp-pt' });
    const head = h('div', { class: 'mp-pt__head' },
        h('div', { class: 'mp-pt__brand', text: 'Patreon' }),
        h('div', { class: 'mp-pt__tagline', text: '让喜欢的创作者继续创作' }),
    );
    const scroll = h('div', { class: 'mp-pt__scroll' });
    const tabbar = h('div', { class: 'mp-pt__tabbar' });

    const TABS = [['discover', '发现', 'home'], ['subs', '我的会员', 'heart'], ['saved', '收藏', 'star']];
    for (const [id, label, glyph] of TABS) {
        tabbar.appendChild(h('button', { type: 'button', class: 'mp-pt__tab', 'data-tab': id, onclick: () => { tab = id; draw(); } },
            icon(glyph), h('span', { class: 'mp-pt__tablabel', text: label })));
    }
    el.append(head, scroll, tabbar);
    host.appendChild(el);

    const subOf = creator => pt.subs[creator.name] || null;
    const levelOfSub = sub => sub ? (Number(sub.level) || 0) : -1;
    const isUnlocked = (post, creator) => tierLevel(post.tier) === 0 || levelOfSub(subOf(creator)) >= tierLevel(post.tier);

    function emptyBox(title, text, label, onclick, glyph) {
        return h('div', { class: 'mp-pt__empty' },
            h('div', { class: 'mp-pt__emptyico' }, icon(glyph || 'heart')),
            h('div', { class: 'mp-pt__emptytitle', text: title }),
            h('p', { class: 'mp-pt__emptytext', text: text }),
            label ? h('button', { type: 'button', class: 'mp-pt__emptybtn', text: label, onclick }) : null);
    }

    function creatorCard(c) {
        const sub = subOf(c);
        return h('div', { class: 'mp-pt__card', onclick: () => openCreator(c) },
            h('div', { class: 'mp-pt__cover mp-pt__cover--' + (c.cover || 0) },
                h('span', { class: 'mp-pt__coverletter', text: String(c.name || '?').slice(0, 1) })),
            h('div', { class: 'mp-pt__cardbody' },
                h('div', { class: 'mp-pt__cardrow' },
                    h('div', { class: 'mp-pt__cardwho' },
                        h('div', { class: 'mp-pt__cardname' }, c.name,
                            sub ? h('span', { class: 'mp-pt__subpill', text: sub.name }) : null),
                        h('div', { class: 'mp-pt__cardrole', text: c.role || '创作者' })),
                    h('span', { class: 'mp-pt__from', text: '¥' + TIERS[0].price + ' / 月起' })),
                h('p', { class: 'mp-pt__blurb', text: c.blurb || '' }),
                h('div', { class: 'mp-pt__stats' },
                    h('span', { class: 'mp-pt__stat' }, icon('heart'), ' ' + (c.fans || 0) + ' 位会员'),
                    h('span', { class: 'mp-pt__stat' }, icon('comment'), ' ' + ((pt.posts[c.name] || []).length) + ' 篇作品'))));
    }

    function drawDiscover() {
        scroll.innerHTML = '';
        scroll.append(
            h('div', { class: 'mp-pt__hero' },
                h('div', { class: 'mp-pt__herotitle', text: '发现创作者' }),
                h('div', { class: 'mp-pt__herosub', text: '支持你喜欢的创作者，解锁只属于会员的内容。' })),
            h('div', { class: 'mp-pt__searchbox' }, icon('search'),
                h('input', {
                    type: 'search', class: 'mp-pt__search', placeholder: '搜创作者、身份或简介', value: query,
                    oninput: ev => { query = ev.target.value.trim(); paintCards(); },
                })));
        const cards = h('div', { class: 'mp-pt__creators' });
        scroll.appendChild(cards);
        function paintCards() {
            cards.innerHTML = '';
            const q = query.toLowerCase();
            const list = pt.creators.filter(c => !q || [c.name, c.role, c.blurb].join(' ').toLowerCase().includes(q));
            if (!list.length) cards.appendChild(emptyBox('没有找到创作者', '换个词试试。', '清空搜索', () => { query = ''; draw(); }, 'search'));
            else list.forEach(c => cards.appendChild(creatorCard(c)));
        }
        paintCards();
    }

    function drawSubs() {
        scroll.innerHTML = '';
        const list = pt.creators.filter(c => pt.subs[c.name]);
        if (!list.length) {
            scroll.appendChild(emptyBox('还没有加入任何会员', '在「发现」里找到喜欢的创作者，加入会员就能看到限定内容。', '去发现创作者', () => { tab = 'discover'; draw(); }, 'heart'));
            return;
        }
        const total = list.reduce((sum, c) => sum + (Number(pt.subs[c.name].price) || 0), 0);
        scroll.append(h('div', { class: 'mp-pt__hero' },
            h('div', { class: 'mp-pt__herotitle', text: '我的会员' }),
            h('div', { class: 'mp-pt__herosub', text: '你支持了 ' + list.length + ' 位创作者 · 每月 ¥' + total })));
        for (const c of list) {
            const s = pt.subs[c.name];
            scroll.appendChild(h('div', { class: 'mp-pt__subcard' },
                avatar({ name: c.name, size: 46, link: false }),
                h('div', { class: 'mp-pt__submain' },
                    h('div', { class: 'mp-pt__subname', text: c.name }),
                    h('div', { class: 'mp-pt__submeta', text: (s.name || '会员') + ' · ¥' + (s.price || 0) + ' / 月' })),
                h('button', { type: 'button', class: 'mp-pt__mini', text: '查看', onclick: () => openCreator(c) })));
        }
    }

    function drawSaved() {
        scroll.innerHTML = '';
        const list = [];
        for (const c of pt.creators) for (const p of (pt.posts[c.name] || [])) if (pt.saved.includes(p.id)) list.push({ c, p });
        if (!list.length) {
            scroll.appendChild(emptyBox('还没有收藏的帖子', '在帖子详情里点「收藏」，回来这里就能找到。', '去逛逛', () => { tab = 'discover'; draw(); }, 'star'));
            return;
        }
        scroll.append(h('div', { class: 'mp-pt__hero' },
            h('div', { class: 'mp-pt__herotitle', text: '收藏' }),
            h('div', { class: 'mp-pt__herosub', text: '共 ' + list.length + ' 篇帖子' })));
        for (const { c, p } of list) {
            const locked = !isUnlocked(p, c);
            scroll.appendChild(h('div', { class: 'mp-pt__saveditem', onclick: () => openCreator(c) },
                h('div', { class: 'mp-pt__savedname', text: c.name }), 
                h('div', { class: 'mp-pt__savedtitle', text: p.title || '' }),
                h('div', { class: 'mp-pt__savedmeta', text: (locked ? '🔒 ' + TIER_LABEL[p.tier] + ' · ' : '') + (p.time || '') }),
                h('button', {
                    type: 'button', class: 'mp-pt__mini', text: '取消收藏',
                    onclick: ev => { ev.stopPropagation(); pt.saved = pt.saved.filter(id => id !== p.id); saveNow('data'); draw(); },
                })));
        }
    }

    function draw() {
        tabbar.querySelectorAll('.mp-pt__tab').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
        scroll.scrollTop = 0;
        if (tab === 'discover') drawDiscover();
        else if (tab === 'subs') drawSubs();
        else drawSaved();
    }

    function openCreator(creator) {
        const page = h('div', { class: 'mp-pt-page' });
        const pscroll = h('div', { class: 'mp-pt-page__scroll' });
        const bar = h('div', { class: 'mp-pt-page__bar' },
            h('button', { type: 'button', class: 'mp-pt-page__back', 'aria-label': '返回', onclick: () => { page.remove(); draw(); } }, icon('back')),
            h('div', { class: 'mp-pt-page__title', text: creator.name }),
            h('button', { type: 'button', class: 'mp-pt-page__more', 'aria-label': '刷新', onclick: () => paintPage() }, icon('refresh')));
        page.append(bar, pscroll);
        el.appendChild(page);
        let generating = false;

        function chooseTier(i, after) {
            const t = TIERS[i];
            const sub = pt.subs[creator.name];
            if (sub && levelOfSub(sub) === i) { toast('你已经是' + t.name + '了'); return; }
            const button = h('button', { type: 'button', class: 'mp-btn primary small', text: '确认加入 ¥' + t.price + ' / 月' });
            const dlg = sheet({
                title: sub ? '切换会员档位' : '加入会员',
                content: h('div', { class: 'mp-pt__sheetbody' },
                    h('div', { class: 'mp-pt__sheetname', text: creator.name + ' · ' + t.name }),
                    h('div', { class: 'mp-pt__sheetprice', text: '¥' + t.price + ' / 月' }),
                    ...t.perks.map(p => h('div', { class: 'mp-pt__perk' }, h('i', { text: '✓' }), h('span', { text: p }))),
                    h('div', { class: 'mp-st-hint', text: '这是故事里的模拟订阅，不会真的扣款。' })),
                actions: button,
            });
            try { dlg.el?.classList.add('mp-pt-sheet'); } catch { /* ignore */ }
            button.onclick = () => {
                pt.subs[creator.name] = { level: i, name: t.name, price: t.price, ts: Date.now() };
                saveNow('data');
                try { dlg.close(); } catch { /* ignore */ }
                toast('订阅成功，会员内容已解锁');
                paintPage();
                draw();
                after?.();
            };
        }

        function manage() {
            const sub = pt.subs[creator.name];
            if (!sub) return;
            const cancel = h('button', { type: 'button', class: 'mp-btn small', text: '取消会员资格' });
            const dlg = sheet({
                title: '管理会员资格',
                content: h('div', { class: 'mp-pt__sheetbody' },
                    h('div', { class: 'mp-pt__sheetname', text: creator.name + ' · ' + sub.name }),
                    h('div', { class: 'mp-pt__sheetprice', text: '¥' + sub.price + ' / 月' }),
                    h('div', { class: 'mp-st-hint', text: '取消后，会员限定内容会重新上锁。' })),
                actions: cancel,
            });
            try { dlg.el?.classList.add('mp-pt-sheet'); } catch { /* ignore */ }
            cancel.onclick = () => {
                delete pt.subs[creator.name];
                saveNow('data');
                try { dlg.close(); } catch { /* ignore */ }
                toast('已取消会员资格');
                paintPage();
                draw();
            };
        }

        function tierCard(i) {
            const t = TIERS[i];
            const sub = pt.subs[creator.name];
            const cur = sub ? levelOfSub(sub) : -1;
            const isCur = cur === i;
            const label = isCur ? '当前会员' : sub ? '换成' + t.name : '成为会员';
            return h('div', { class: 'mp-pt__tier' + (isCur ? ' is-current' : '') + (i === 1 ? ' is-featured' : '') },
                i === 1 ? h('span', { class: 'mp-pt__hot', text: '最受欢迎' }) : null,
                h('div', { class: 'mp-pt__tiername', text: t.name }),
                h('div', { class: 'mp-pt__tierprice' }, '¥' + t.price, h('small', { text: ' / 月' })),
                h('div', { class: 'mp-pt__perks' }, ...t.perks.map(p => h('div', { class: 'mp-pt__perk' }, h('i', { text: '✓' }), h('span', { text: p })))),
                h('button', { type: 'button', class: 'mp-pt__join' + (isCur ? ' is-current' : ''), text: label, onclick: ev => { ev.stopPropagation(); chooseTier(i); } }));
        }

        function postCard(post) {
            const open = isUnlocked(post, creator);
            return h('div', { class: 'mp-pt__post' + (open ? '' : ' is-locked'), onclick: () => openPost(post) },
                h('div', { class: 'mp-pt__post-top' },
                    h('span', { class: 'mp-pt__post-tag' + (post.tier === 'public' ? ' is-free' : ''), text: (open ? (post.tier === 'public' ? '公开' : '✓ 已解锁 · ') : '🔒 ') + TIER_LABEL[post.tier || 'public'] }),
                    h('span', { class: 'mp-pt__post-time', text: post.time || '' })),
                h('div', { class: 'mp-pt__post-title', text: post.title || '无题' }),
                h('div', { class: 'mp-pt__post-text', text: open ? post.text : String(post.text || '').slice(0, 38) + '…' }),
                open ? null : h('div', { class: 'mp-pt__lockedbar', text: '订阅后查看全文' }),
                h('div', { class: 'mp-pt__post-act' },
                    h('span', { class: 'mp-pt__stat' }, icon('heart'), String(post.likes || 0)),
                    h('span', { class: 'mp-pt__stat' }, icon('comment'), String(post.comments || 0))));
        }

        async function genMore() {
            if (generating) return;
            generating = true;
            paintPage();
            try {
                const fresh = await generatePatreonPosts({
                    creator: creator.name, role: creator.role || '', blurb: creator.blurb || '',
                    titles: (pt.posts[creator.name] || []).slice(0, 12).map(p => p.title),
                });
                const list = pt.posts[creator.name] || (pt.posts[creator.name] = []);
                const stamp = Date.now();
                fresh.forEach((p, i) => list.unshift({
                    id: creator.name + '/ai-' + stamp + '-' + i,
                    tier: ['public', 'member', 'top'].includes(p.tier) ? p.tier : 'public',
                    title: p.title || '新动态', text: p.text || '', time: '刚刚',
                    likes: Math.floor(Math.random() * 40), comments: 0,
                }));
                saveNow('data');
                toast('更新了 ' + fresh.length + ' 条动态');
            } catch (e) {
                toast('没写出来：' + friendlyError(e));
            } finally {
                generating = false;
                paintPage();
            }
        }

        function paintPage() {
            const sub = pt.subs[creator.name];
            const posts = pt.posts[creator.name] || [];
            pscroll.innerHTML = '';
            pscroll.append(
                h('div', { class: 'mp-pt__cover mp-pt__cover--' + (creator.cover || 0) },
                    h('span', { class: 'mp-pt__coverletter', text: String(creator.name || '?').slice(0, 1) })),
                h('div', { class: 'mp-pt__profile' },
                    h('div', { class: 'mp-pt__pfavatar' }, avatar({ name: creator.name, size: 64, link: false })),
                    h('div', { class: 'mp-pt__pfname', text: creator.name }),
                    h('div', { class: 'mp-pt__pfrole', text: creator.role || '创作者' }),
                    h('div', { class: 'mp-pt__pfmeta', text: (creator.fans || 0) + ' 位会员 · ' + posts.length + ' 篇作品' }),
                    h('p', { class: 'mp-pt__about', text: creator.blurb || '' })),
                ...(sub ? [h('div', { class: 'mp-pt__mybar' },
                    h('span', { text: '你已经是「' + sub.name + '」会员' }),
                    h('button', { type: 'button', class: 'mp-pt__mini', text: '管理会员', onclick: manage }))] : []),
                h('div', { class: 'mp-pt__sectionhead' }, h('span', { text: '会员档位' })),
                h('div', { class: 'mp-pt__tiers' }, ...TIERS.map((t, i) => tierCard(i))),
                h('div', { class: 'mp-pt__sectionhead' }, h('span', { text: '近期作品' }),
                    h('button', { type: 'button', class: 'mp-pt__aibtn', text: generating ? '正在写…' : 'AI 写新动态', onclick: genMore })),
            );
            if (!posts.length) pscroll.appendChild(emptyBox('还没有作品', '订阅之后，创作者的新动态会出现在这里。', null, null, 'note'));
            posts.forEach(p => pscroll.appendChild(postCard(p)));
            pscroll.appendChild(h('div', { class: 'mp-pt__endnote', text: '已展示全部 ' + posts.length + ' 篇作品' }));
        }

        function openPost(post) {
            const page2 = h('div', { class: 'mp-pt-page mp-pt-page--post' });
            const s2 = h('div', { class: 'mp-pt-page__scroll' });
            page2.append(
                h('div', { class: 'mp-pt-page__bar' },
                    h('button', { type: 'button', class: 'mp-pt-page__back', 'aria-label': '返回', onclick: () => page2.remove() }, icon('back')),
                    h('div', { class: 'mp-pt-page__title', text: post.title || '帖子' }),
                    h('div', { class: 'mp-pt-page__spacer' })),
                s2);
            el.appendChild(page2);

            function paintPost() {
                const open = isUnlocked(post, creator);
                s2.innerHTML = '';
                s2.append(
                    h('div', { class: 'mp-pt__posttopline' },
                        h('span', { class: 'mp-pt__post-tag' + (post.tier === 'public' ? ' is-free' : ''), text: TIER_LABEL[post.tier || 'public'] }),
                        h('span', { class: 'mp-pt__post-time', text: post.time || '' })),
                    h('h2', { class: 'mp-pt__posttitle', text: post.title || '' }),
                    h('div', { class: 'mp-pt__authorline' }, avatar({ name: creator.name, size: 24, link: false }), h('span', { text: creator.name })));
                if (open) {
                    s2.appendChild(h('div', { class: 'mp-pt__postbody', text: post.text || '' }));
                    const likedBtn = h('button', {
                        type: 'button', class: 'mp-pt__action' + (post.liked ? ' on' : ''),
                        onclick: () => { post.liked = !post.liked; post.likes = Math.max(0, Number(post.likes || 0) + (post.liked ? 1 : -1)); saveNow('data'); paintPost(); },
                    }, icon('heart'), String(post.likes || 0));
                    const savedNow = pt.saved.includes(post.id);
                    const savedBtn = h('button', {
                        type: 'button', class: 'mp-pt__action' + (savedNow ? ' on' : ''),
                        text: savedNow ? '★ 已收藏' : '☆ 收藏',
                        onclick: () => { pt.saved = savedNow ? pt.saved.filter(id => id !== post.id) : [...pt.saved, post.id]; saveNow('data'); paintPost(); draw(); },
                    });
                    s2.appendChild(h('div', { class: 'mp-pt__actions' }, likedBtn, savedBtn));

                    const comments = createComments(post, 'Patreon');
                    const input = h('input', { type: 'text', class: 'mp-cm__input', placeholder: '说点什么…' });
                    comments.setQuoter?.(q => { input.value = q; input.focus?.(); });
                    const send = () => {
                        const v = input.value.trim();
                        if (!v) return;
                        comments.add(v);
                        input.value = '';
                    };
                    s2.appendChild(h('div', { class: 'mp-pt__comments' }, comments.el,
                        h('div', { class: 'mp-cm__composer' }, input,
                            h('button', { type: 'button', class: 'mp-cm__send', onclick: send }, '发送'))));
                } else {
                    s2.appendChild(h('div', { class: 'mp-pt__lockbox' },
                        h('div', { class: 'mp-pt__lockico' }, icon('lock')),
                        h('div', { class: 'mp-pt__locktitle', text: '这是' + TIER_LABEL[post.tier] + '内容' }),
                        h('p', { class: 'mp-pt__locktext', text: '加入会员后，就能看到这一篇的全文。' }),
                        h('button', { type: 'button', class: 'mp-pt__emptybtn', text: '去加入会员', onclick: () => chooseTier(tierLevel(post.tier), paintPost) })));
                }
            }
            paintPost();
        }

        paintPage();
        return page;
    }

    draw();
    return {
        refresh: draw,
        // 酒馆启动完会再 initStore 一次，data 会被 normalizeData 换成新对象。
        // 这时要跟上新对象，否则之后点的赞 / 收藏都写进了已经被丢掉的那份。
        repaint: () => {
            const fresh = getData().patreon;
            if (fresh && fresh !== pt) {
                pt = fresh;
                el.querySelectorAll('.mp-pt-page').forEach(n => n.remove());
                draw();
            }
        },
    };
}
