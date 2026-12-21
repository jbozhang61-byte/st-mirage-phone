import { inbox, reels } from './studio.js';
/** 六个社交 App 的界面：同一套骨架，按 App 换布局。 */
import { h, icon, avatar, sheet, toast } from '../render.js';
import { num, moodOf, feedContext, bindAutoMore, showPill } from './feed-common.js';
import { generateGossip } from '../ai.js';
import { SOCIAL } from '../social.js';
import { generateSocial, friendlyError } from '../ai.js';
import { resolveImage, storeImage } from '../images.js';
import { getCast, getFeed, setFeed, saveNow, getData } from '../store.js';
import { openProfile } from './profile.js';
import { userName, personaAvatarUrl } from '../st.js';
import { artFor } from '../art.js';
import { cachedImage, warmImages } from '../imagegen.js';
import { openVideo } from './video.js';
import { openComments, createComments } from './comments.js';

export function mountSocial(appId) {
    return (host, { nav }) => mount(host, nav, appId);
}

function mount(host, nav, appId) {
    const config = SOCIAL[appId];
    const dark = appId === 'x';
    const meta = {
        x: { color: '#0f1419' }, instagram: { color: '#c13584' }, reddit: { color: '#ff4500' },
        zhihu: { color: '#0066ff' }, quora: { color: '#b92b27' }, youtube: { color: '#ff0000' },
    }[appId] || { color: '#333' };
    nav.setChrome?.(dark ? 'dark' : 'light');
    let items = [];
    const ig = appId === 'instagram';
    const me = userName() || '我';
    let stopReels;
    let socTab = 'feed';
    let gossipBusy = false;
    let loading = false;

    const el = h('div', { class: 'mp-soc' + (dark ? ' is-dark' : '') });
    const body = h('div', { class: 'mp-soc__body' });
    const head = h('div', { class: 'mp-soc__head' },
        h('div', { class: 'mp-soc__brand', style: { color: meta.color }, text: config.name }),
        h('div', { class: 'mp-soc__tools' },
            h('button', { type: 'button', class: 'mp-soc__me', 'aria-label': '个人主页', onclick: () => ig ? profile(me) : openProfile(appId, items) }, avatar({ name: userName() || '我', size: 24, src: personaAvatarUrl() })),
            ['x', 'reddit', 'zhihu', 'quora'].includes(appId) ? h('button', { type: 'button', class: 'mp-soc__refresh', 'aria-label': '发帖', onclick: () => openComposer() }, icon('plus')) : null,
            h('button', { type: 'button', class: 'mp-soc__refresh', 'aria-label': '刷新', onclick: () => refresh('replace') }, icon('refresh')),
        ),
    );
    // 八卦页签：读最近的正文，写网友爆料
    const tabBar = h('div', { class: 'mp-wb__tabs' });
    const setTab = value => {
        socTab = value;
        body.scrollTop = 0;
        el.querySelectorAll('.mp-ig-nav button').forEach(button => button.classList.toggle('on', button.dataset.target === value));
        tabBar.querySelectorAll('.mp-wb__tab').forEach(node => {
            node.classList.toggle('on', node.dataset.tab === value);
        });
        render(items);
    };
    tabBar.append(
        h('button', { type: 'button', class: 'mp-wb__tab on', 'data-tab': 'feed', text: '主页', onclick: () => setTab('feed') }),
        h('button', { type: 'button', class: 'mp-wb__tab', 'data-tab': 'gossip', text: '八卦', onclick: () => setTab('gossip') }),
    );
    const find = h('input', { class: 'mp-inbox-find', type: 'search', placeholder: '搜索作者、标题或正文', oninput: () => render(items) });
    const labels = { x: '书签', instagram: '已收藏', youtube: '稍后观看', reddit: '已保存', zhihu: '收藏夹', quora: '书签' };
    for (const [key, text] of [['following', '关注'], ['saved', labels[appId] || '收藏'], ['search', '搜索']]) {
        tabBar.append(h('button', { type: 'button', class: 'mp-wb__tab', 'data-tab': key, text,
            onclick: () => { setTab(key); body.scrollTop = 0; if (key === 'search') find.focus(); } }));
    }
    el.append(head, tabBar, find, body);
    if (ig) {
        head.querySelector('.mp-soc__tools').prepend(h('button',{type:'button',class:'mp-soc__refresh mp-direct-open','aria-label':'私信',onclick:()=>inbox(el,items)},icon('message')));
        const rail = h('nav', { class: 'mp-ig-nav', 'aria-label': 'Instagram' });
        for (const [id, label, glyph] of [['feed','首页','home'],['search','探索','search'],['create','发布','plus'],['reels','Reels','play'],['liked','喜欢','heart'],['profile','我的','user']]) {
            rail.append(h('button', { type: 'button', class: id === 'feed' ? 'on' : '', 'data-target': id, 'aria-label': label,
                onclick: () => {
                    if (id === 'reels') { stopReels?.(); stopReels=reels(el,items,imageFor,persistSocial); return; }
                    if (id === 'create') return publishPhoto();
                    if (id === 'profile') return profile(me);
                    setTab(id);
                } }, icon(glyph), h('span', { text: label })));
        }
        el.append(rail);
    }
    host.appendChild(el);
    window.addEventListener('mp-image', applyImages);

    function imgKey(item) { return String(item.id || item.author || item.text || '').slice(0, 80); }
    function imageFor(item) {
        if (item.photoId) {
            const url = resolveImage(item.photoId);
            return url ? 'url("' + url + '")' : 'linear-gradient(#292929,#555)';
        }
        return cachedImage(imgKey(item)) || artFor(item.id + item.author + item.text, moodOf(item)); }
    function applyImages() {
        body.querySelectorAll('[data-imgkey]').forEach(node => {
            const url = cachedImage(node.dataset.imgkey);
            if (url && node.dataset.local !== '1') node.style.backgroundImage = url;
        });
    }

    function persistSocial() {
        try { setFeed(appId, items); saveNow('data'); } catch { /* ignore */ }
    }

    function render(list) {
        items = Array.isArray(list) ? list : [];
        if (ig) {
            const mine = getData().socialStories?.instagramPosts || [];
            const ids = new Set(mine.map(post => post.id));
            items = [...mine, ...items.filter(post => !ids.has(post.id))];
        }
        body.innerHTML = '';
        find.hidden = socTab !== 'search';
        if (socTab === 'gossip') { renderGossip(); return; }
        const q = find.value.trim().toLowerCase();
        const visible = items.filter(item => {
            if (socTab === 'liked') return !!item.liked;
            if (socTab === 'saved') return item.favorited;
            if (socTab === 'following') return !!getData().follows?.[item.author];
            if (socTab === 'search') return [item.author, item.title, item.text, item.handle].join(' ').toLowerCase().includes(q);
            return true;
        });
        if (!visible.length && socTab !== 'feed') {
            const hint = { liked: '双击照片或点爱心，喜欢的帖子会出现在这里', saved: '还没有收藏，打开帖子即可保存', following: '关注作者后，他们的帖子会出现在这里', search: '没有找到相关帖子' };
            body.append(h('div', { class: 'mp-list-empty', text: hint[socTab] }));
            return;
        }
        if (ig && ['search', 'liked', 'saved'].includes(socTab)) {
            body.append(photoGrid(visible));
            return;
        }
        if (appId === 'x') body.appendChild(timeline(visible));
        else if (appId === 'instagram') body.appendChild(gallery(visible));
        else if (appId === 'reddit') body.appendChild(threads(visible));
        else if (appId === 'youtube') body.appendChild(videos(visible));
        else body.appendChild(qa(visible));
        if (!items.length) body.appendChild(h('div', { class: 'mp-soc__empty', text: '这里还空着，点右上角刷新。' }));
        if (appId === 'instagram' || appId === 'youtube') warmImages(items.filter(post => !post.photoId), item => [item.author, item.title, item.text].filter(Boolean).join('，'), 2);
    }

    /** 八卦区：最近正文 -> 网友爆料。 */
    function renderGossip() {
        const saved = getData().gossip;
        const list = Array.isArray(saved?.items) ? saved.items : [];
        const wrap = h('div', { class: 'mp-wb__gossip' },
            h('div', { class: 'mp-wb__gossip-head' },
                h('div', {},
                    h('div', { class: 'mp-wb__gossip-title', text: '八卦' }),
                    h('div', { class: 'mp-wb__gossip-sub', text: '照最近的正文，看看大家在传什么' })),
                h('button', {
                    type: 'button', class: 'mp-wb__gossip-btn',
                    text: gossipBusy ? '正在打听…' : (list.length ? '换一批' : '听听新瓜'),
                    onclick: () => loadGossip(),
                }),
            ),
        );
        if (!list.length) wrap.appendChild(h('div', { class: 'mp-soc__empty', text: '还没有瓜，点右上「听听新瓜」。' }));
        for (const post of list) {
            wrap.appendChild(h('div', { class: 'mp-wb__gossip-card', onclick: () => openDetailPage(post) },
                h('div', { class: 'mp-wb__gossip-line' },
                    h('span', { class: 'mp-wb__gossip-author', text: '@' + post.author }),
                    h('span', { class: 'mp-wb__hot-tag', text: post.hot || '' })),
                h('div', { class: 'mp-wb__gossip-name', text: post.title }),
                h('div', { class: 'mp-wb__gossip-text', text: post.text }),
            ));
        }
        body.appendChild(wrap);
    }

    async function loadGossip() {
        if (gossipBusy) return;
        gossipBusy = true;
        render(items);
        try {
            const next = await generateGossip({ app: config.name });
            const previous = Array.isArray(getData().gossip?.items) ? getData().gossip.items : [];
            const seen = new Set(previous.map(item => item.title + item.text));
            const added = next.filter(item => !seen.has(item.title + item.text));
            const data = getData();
            data.gossip = { items: [...added, ...previous].slice(0, 60), at: Date.now() };
            saveNow('data');
            toast('又听到 ' + added.length + ' 条');
        } catch {
            toast('这次没打听到什么', 2600);
        } finally {
            gossipBusy = false;
            render(items);
        }
    }

    function timeline(items) {
        const wrap = h('div', { class: 'mp-soc__list' });
        for (const item of items) {
            wrap.appendChild(h('div', { class: 'mp-soc__post', onclick: () => openDetailPage(item) },
                avatar({ name: item.author, size: 38 }),
                h('div', { class: 'mp-soc__main' },
                    h('div', { class: 'mp-soc__line' }, h('b', { text: item.author }), h('span', { class: 'mp-soc__handle', text: item.handle + ' · ' + item.time })),
                    h('div', { class: 'mp-soc__text', text: item.text }),
                    h('div', { class: 'mp-soc__acts' },
                        h('span', {}, icon('comment'), num(item.comments)), h('span', {}, icon('refresh'), num(item.reposts)), h('span', {}, icon('heart'), num(item.likes))),
                ),
            ));
        }
        return wrap;
    }

    function photoGrid(posts, beforeOpen) {
        const grid = h('div', { class: 'mp-ig-grid' });
        for (const post of posts) grid.append(h('button', { type: 'button', 'aria-label': post.author + ' · ' + (post.text || '照片'),
            style: { backgroundImage: imageFor(post) }, onclick: () => { beforeOpen?.(); openDetailPage(post); } }));
        return grid;
    }

    function profile(name) {
        const own = name === me;
        const posts = items.filter(p => p.author === name);
        const follows = getData().follows || {};
        const info = h('div', { class: 'mp-ig-account' },
            avatar({ name, size: 68, link: false, src: own ? personaAvatarUrl() : '' }),
            h('div', {}, h('b', { text: name }), h('p', { text: posts.length + ' 篇帖子' + (own ? ' · 关注 ' + Object.keys(follows).length + ' 人' : '') })));
        const buttons = h('div', { class: 'mp-ig-buttons' });
        const content = h('div', { class: 'mp-ig-profile' }, info, buttons);
        const box = sheet({ title: name, content, height: '85%' });
        const action = (text, fn) => buttons.append(h('button', { type: 'button', text, onclick: () => { box.close(); fn(); } }));
        if (own) {
            action('新帖子', publishPhoto);
            action('已收藏', () => setTab('saved'));
            action('我的故事', () => viewStory({ name: me }));
        } else {
            action(follows[name] ? '取消关注' : '关注', () => {
                if (follows[name]) delete follows[name]; else follows[name] = Date.now();
                getData().follows = follows;
                saveNow('data');
                render(items);
            });
            action('发消息', () => {
                inbox(el, items, name);
            });
        }
        content.append(posts.length ? photoGrid(posts, () => box.close()) : h('p', { class: 'mp-list-empty', text: '还没有发布照片' }));
    }

    function publishPhoto() {
        const file = h('input', { type: 'file', accept: 'image/*' });
        const preview = h('img', { hidden: true, alt: '照片预览' });
        const caption = h('textarea', { class: 'mp-input', rows: 3, placeholder: '写下说明或添加 #话题…' });
        let url;
        file.onchange = () => {
            if (url) URL.revokeObjectURL(url);
            const picked = file.files[0];
            preview.hidden = !picked;
            if (picked) preview.src = url = URL.createObjectURL(picked);
        };
        const publish = h('button', { type: 'button', class: 'mp-btn primary small', text: '分享', onclick: async () => {
            const picked = file.files[0];
            if (!picked) return toast('请选择照片');
            publish.disabled = true;
            const current = getData();
            try {
                const photo = await storeImage(picked);
                if (!resolveImage(photo.id)) throw Error('本机图片空间不足');
                if (getData() !== current || !el.isConnected || !box.el.closest('.mp-sheet.in')) return;
                const post = { id: 'instagram-mine-' + photo.id, photoId: photo.id, author: me, text: caption.value.trim(),
                    time: '刚刚', likes: 0, comments: 0 };
                current.socialStories ||= {};
                const posts = current.socialStories.instagramPosts ||= [];
                posts.unshift(post);
                items.unshift(post);
                persistSocial();
                box.close();
                setTab('feed');
            } catch (error) { toast(error.message); }
            finally { publish.disabled = false; }
        } });
        const box = sheet({ title: '新帖子', content: h('div', { class: 'mp-ig-publish' }, preview, file, caption,
            h('small', { text: '发布到幻镜动态。照片保存在本机相册缓存中。' })), actions: publish });
        box.done.then(() => { if (url) URL.revokeObjectURL(url); });
    }

    function addStory() {
        const input = h('textarea', { class: 'mp-input', rows: '3', placeholder: '记录今天的瞬间…' });
        const dialog = sheet({
            title: '你的故事',
            content: h('div', { class: 'mp-field-list' }, input),
            actions: h('button', {
                class: 'mp-btn primary small', type: 'button', text: '发布',
                onclick: () => {
                    const text = input.value.trim();
                    if (!text) { toast('写点什么'); return; }
                    const data = getData();
                    data.socialStories = data.socialStories || {};
                    data.socialStories[appId] = [...(data.socialStories[appId] || []), { text: text.slice(0, 300), ts: Date.now() }].slice(-20);
                    saveNow('data');
                    dialog.close();
                    render(items);
                    toast('故事已发布');
                },
            }),
        });
    }

    function currentStories() {
        return (getData().socialStories?.[appId] || []).filter(story => Date.now() - story.ts < 86400000);
    }

    function viewStory(person) {
        const own = person.name === me;
        const posts = own ? currentStories() : items.filter(post => post.author === person.name);
        if (!posts.length) return own ? addStory() : profile(person.name);
        let index = own ? posts.length - 1 : 0;
        const stage = h('div', { class: 'mp-ig-story' });
        const box = sheet({ title: person.name + (own ? ' · 24 小时故事' : ' · 动态精选'), content: stage });
        function show() {
            const story = posts[index];
            stage.style.backgroundImage = own ? artFor(String(story.ts), 'dusk') : imageFor(story);
            stage.replaceChildren(h('span', { text: (index + 1) + ' / ' + posts.length }),
                h('p', { text: story.text || story.title }),
                h('div', { class: 'mp-ig-buttons' },
                    h('button', { type: 'button', text: '上一条', disabled: !index, onclick: () => { index--; show(); } }),
                    h('button', { type: 'button', text: own ? '添加故事' : '查看帖子', onclick: () => { box.close(); if (own) addStory(); else openDetailPage(story); } }),
                    h('button', { type: 'button', text: index + 1 < posts.length ? '下一条' : '完成', onclick: () => { if (++index < posts.length) show(); else box.close(); } })));
        }
        show();
    }

    function gallery(items) {
        const wrap = h('div', { class: 'mp-soc__igfeed' });
        const stories = h('div', { class: 'mp-soc__stories' });
        stories.append(h('div', { class: 'mp-soc__story', onclick: () => viewStory({ name: me }) },
            avatar({ name: me, size: 52, link: false }), h('span', { text: currentStories().length ? '你的故事' : '＋ 故事' })));
        const authors = [...new Set(items.map(post => post.author))].filter(name => name && name !== me);
        for (const name of authors.slice(0, 12)) {
            stories.append(h('div', { class: 'mp-soc__story', onclick: () => viewStory({ name }) },
                h('span', { class: 'mp-soc__ring' }, avatar({ name, size: 52, link: false })), h('span', { text: name })));
        }
        wrap.append(stories);
        for (const item of items) {
            wrap.appendChild(h('article', { class: 'mp-soc__igcard' },
                h('div', { class: 'mp-soc__ighead', onclick: () => profile(item.author) }, avatar({ name: item.author, size: 32, link: false }), h('b', { text: item.author })),
                h('div', { class: 'mp-soc__igcover', 'data-local': item.photoId ? '1' : '0', 'data-imgkey': imgKey(item), 'data-mood': moodOf(item), style: { backgroundImage: imageFor(item) }, onclick: event => {
                    const tile = event.currentTarget;
                    if (tile.openTimer) {
                        clearTimeout(tile.openTimer);
                        tile.openTimer = null;
                        if (!item.liked) tile.nextElementSibling.querySelector('button').click();
                        const love = h('span', { class: 'mp-ig-love', text: '♥' });
                        tile.append(love);
                        setTimeout(() => love.remove(), 750);
                    } else tile.openTimer = setTimeout(() => { tile.openTimer = null; if (tile.isConnected) openDetailPage(item); }, 280);
                } }),
                h('div', { class: 'mp-soc__igbody' },
                    h('div', { class: 'mp-soc__igacts' },
                        (() => {
                            const heart = h('button', { type: 'button', class: 'mp-soc__igact' + (item.liked ? ' on' : '') }, icon('heart'), h('span', { text: num(item.likes + (item.liked ? 1 : 0)) }));
                            heart.addEventListener('click', () => {
                                item.liked = !item.liked;
                                heart.classList.toggle('on', item.liked);
                                heart.lastChild.textContent = num(item.likes + (item.liked ? 1 : 0));
                                persistSocial();
                            });
                            return heart;
                        })(),
                        h('button', { type: 'button', class: 'mp-soc__igact', onclick: () => openDetailPage(item) }, icon('comment'), h('span', { text: num(item.comments) })),
                        h('button',{type:'button',class:'mp-soc__igact','aria-label':'分享帖子',onclick:()=>inbox(el,items,null,{...item,cover:imageFor(item)})},icon('send')),
                        h('button', { type: 'button', class: 'mp-soc__igact', 'aria-label': '收藏帖子', 'aria-pressed': String(!!item.favorited), onclick: event => {
                            item.favorited = !item.favorited;
                            event.currentTarget.setAttribute('aria-pressed', String(item.favorited));
                            persistSocial();
                            if (socTab === 'saved') render(items);
                        } }, icon('star')),
                    ),
                    h('div', { class: 'mp-soc__igcap' }, h('b', { text: item.author + ' ' }), item.text),
                ),
            ));
        }
        return wrap;
    }

    function openPost(item) {
        const image = imageFor(item);
        const s = sheet({ title: '', content: h('div', { class: 'mp-soc__detail' },
            h('div', { class: 'mp-soc__detail-cover', style: { backgroundImage: image } }),
            h('div', { class: 'mp-soc__detail-text', text: item.text }),
            h('div', { class: 'mp-soc__detail-foot' },
                h('span', { text: '♥ ' + num(item.likes) }),
                h('button', { type: 'button', class: 'mp-soc__detail-btn', onclick: () => openComments(item, 'Instagram') }, '💬 ' + num(item.comments) + ' 条评论'),
            ),
        ) });
        return s;
    }

    function threads(items) {
        const wrap = h('div', { class: 'mp-soc__list' });
        for (const item of items) {
            wrap.appendChild(h('div', { class: 'mp-soc__thread', onclick: () => openDetailPage(item) },
                h('div', { class: 'mp-soc__votes' }, h('span', { text: '▲' }), h('b', { text: num(item.votes) }), h('span', { text: '▼' })),
                h('div', { class: 'mp-soc__main' },
                    h('div', { class: 'mp-soc__sub', text: item.sub || 'r/all' }),
                    h('div', { class: 'mp-soc__title', text: item.title || item.text }),
                    h('div', { class: 'mp-soc__meta', text: item.author + ' · ' + num(item.comments) + ' 条评论' }),
                ),
            ));
        }
        return wrap;
    }

    function qa(items) {
        const wrap = h('div', { class: 'mp-soc__list' });
        for (const item of items) {
            wrap.appendChild(h('div', { class: 'mp-soc__qa', onclick: () => openDetailPage(item) },
                h('div', { class: 'mp-soc__title', text: item.title || item.text }),
                h('div', { class: 'mp-soc__text', text: item.text }),
                h('div', { class: 'mp-soc__meta', text: num(item.answers) + ' 个回答 · ' + num(item.votes) + ' 赞同' }),
            ));
        }
        return wrap;
    }

    function openDetailPage(item) {
        const comments = createComments(item, config.name);
        const chip = document.querySelector('.mp-backchip');
        if (chip) chip.style.display = 'none';
        const closePage = () => { const top = body.scrollTop; page.remove(); render(items); body.scrollTop = top; if (chip) chip.style.display = ''; };
        const input = h('input', { class: 'mp-cm__input', type: 'text', placeholder: '写评论…' });
        comments.setQuoter?.(quote => { input.value = quote; input.focus?.(); });
        const page = h('div', { class: 'mp-soc-page' + (ig ? ' mp-ig-detail' : '') },
            h('div', { class: 'mp-soc-page__bar' },
                h('button', { type: 'button', class: 'mp-soc-page__back', onclick: closePage }, icon('back')),
                h('div', { class: 'mp-soc-page__title', text: ig ? '帖子' : item.title || '详情' }),
                h('button', { type: 'button', class: 'mp-soc-page__act', onclick: () => comments.refresh() }, icon('refresh')),
            ),
            h('div', { class: 'mp-soc-page__scroll' },
                h('div', { class: 'mp-soc-page__body' },
                    appId === 'instagram' ? h('div', { class: 'mp-soc-page__cover', style: { backgroundImage: imageFor(item) } }) : null,
                    h('div', { class: 'mp-soc-page__author', text: item.author || '' }),
                    !ig ? h('h2', { class: 'mp-soc-page__h', text: item.title || item.text }) : null,
                    h('div', { class: 'mp-soc-page__text', text: item.text }),
                    h('div', { class: 'mp-soc__meta', text: (item.time || '刚刚') + ' · ' + num(item.votes || item.answers || item.likes || 0) + ' 喜欢' }),
                    h('div', { class: 'mp-soc-page__acts' },
                        item.video ? h('button', { type: 'button', class: 'mp-soc__detail-btn', onclick: () => openVideo(item) }, '▶ 播放') : null,
                        item.author && (!ig || item.author !== me) ? h('button', {
                            type: 'button', class: 'mp-soc__detail-btn',
                            text: (getData().follows || {})[item.author] ? '已关注' : '关注',
                            onclick: event => {
                                const data = getData();
                                data.follows = data.follows && typeof data.follows === 'object' ? data.follows : {};
                                if (data.follows[item.author]) delete data.follows[item.author];
                                else data.follows[item.author] = Date.now();
                                saveNow('data');
                                event.currentTarget.textContent = data.follows[item.author] ? '已关注' : '关注';
                                toast(data.follows[item.author] ? '已关注 ' + item.author : '已取消关注');
                            },
                        }) : null,
                        (() => {
                            const count = Number(item.likes ?? item.votes ?? item.answers ?? 0) || 0;
                            const like = h('button', { type: 'button', class: 'mp-soc__detail-btn' + (item.liked ? ' is-liked' : ''), onclick: () => {
                                item.liked = !item.liked;
                                like.classList.toggle('is-liked', !!item.liked);
                                like.textContent = (item.liked ? '♥ 已赞 ' : '♥ 赞 ') + num(count + (item.liked ? 1 : 0));
                                persistSocial();
                            } }, (item.liked ? '♥ 已赞 ' : '♥ 赞 ') + num(count + (item.liked ? 1 : 0)));
                            return like;
                        })(),
                        h('button', { type: 'button', class: 'mp-soc__detail-btn', onclick: () => comments.refresh() }, '换评论'),
                        h('button', { type: 'button', class: 'mp-soc__detail-btn' + (item.favorited ? ' is-liked' : ''), text: item.favorited ? '★ 已收藏' : '☆ 收藏', onclick: event => {
                            item.favorited = !item.favorited;
                            event.currentTarget.classList.toggle('is-liked', item.favorited);
                            event.currentTarget.textContent = item.favorited ? '★ 已收藏' : '☆ 收藏';
                            persistSocial();
                            toast(item.favorited ? '已收藏' : '已取消收藏');
                        } }),
                    ),
                ),
                comments.el,
            ),
            h('div', { class: 'mp-soc-page__composer' }, input, h('button', {
                type: 'button', class: 'mp-cm__send',
                onclick: () => { const text = input.value.trim(); if (!text) return; comments.add(text); input.value = ''; toast('已评论'); },
            }, '发送')),
        );
        el.appendChild(page);
    }

    function openDetailSheet(item) {
        sheet({
            title: item.title || '帖子',
            content: h('div', { class: 'mp-soc__detail' },
                h('div', { class: 'mp-soc__detail-text', text: item.text }),
                h('div', { class: 'mp-soc__meta', text: (item.author || '') + ' · ' + (item.time || '刚刚') + ' · ' + num(item.votes || item.answers) + ' 赞同' }),
                h('div', { class: 'mp-soc__detail-actions' },
                    h('button', { type: 'button', class: 'mp-soc__detail-btn', onclick: () => { item.votes = (item.votes || 0) + 1; saveNow('data'); toast('已赞同'); } }, '赞同 ' + num(item.votes || 0)),
                    h('button', { type: 'button', class: 'mp-soc__detail-btn', onclick: () => openComments(item, config.name) }, '评论 ' + num(item.comments || item.answers || 0)),
                ),
            ),
        });
    }

    function openComposer() {
        const title = h('input', { class: 'mp-input', type: 'text', placeholder: appId === 'x' ? '发一条动态…' : '标题' });
        const text = h('textarea', { class: 'mp-input', rows: '4', placeholder: appId === 'x' ? '正文（可留空）' : '正文 / 回答' });
        const sub = appId === 'reddit' ? h('input', { class: 'mp-input', type: 'text', placeholder: '板块，如 r/旧城' }) : null;
        const s = sheet({
            title: appId === 'x' ? '发动态' : '发帖',
            content: h('div', { class: 'mp-field-list' }, title, text, sub),
            actions: h('button', {
                class: 'mp-btn primary small', type: 'button', text: '发布',
                onclick: () => {
                    const body = text.value.trim();
                    if (!title.value.trim() && !body) { toast('写点什么再发'); return; }
                    items.unshift({
                        id: appId + '-mine-' + Date.now(),
                        author: userName() || '我',
                        title: title.value.trim() || body.slice(0, 40),
                        text: body || title.value.trim(),
                        sub: sub?.value.trim() || 'r/mine',
                        time: '刚刚',
                        votes: 0,
                        answers: 0,
                        comments: 0,
                        likes: 0,
                    });
                    setFeed(appId, items);
                    saveNow('data');
                    s.close();
                    render(items);
                    toast('已发布');
                },
            }),
        });
    }

    function videos(items) {
        const grid = h('div', { class: 'mp-soc__videos' });
        for (const item of items) {
            grid.appendChild(h('div', { class: 'mp-soc__video', onclick: () => openVideo(item, { app: 'YouTube' }) },
                h('div', { class: 'mp-soc__vcover', 'data-imgkey': imgKey(item), 'data-mood': moodOf(item), style: { backgroundImage: imageFor(item) } },
                    h('span', { class: 'mp-soc__vplay' }, icon('play', '', 22)),
                    h('span', { class: 'mp-soc__vdur', text: item.duration })),
                h('div', { class: 'mp-soc__vtitle', text: item.title || item.text }),
                h('div', { class: 'mp-soc__meta', text: item.author + ' · ' + item.views + ' 次观看' }),
                h('button', { type: 'button', class: 'mp-video-more', text: '评论与收藏', onclick: event => {
                    event.stopPropagation();
                    openDetailPage(item);
                } }),
            ));
        }
        return grid;
    }

    /** mode='replace' 是刷新按钮（整页重新生成）；默认 'append' 是下滑加载。 */
    function refresh(mode = 'append') {
        const replace = mode === 'replace';
        if (loading) return;
        loading = true;
        let cancelled = false;
        const pill = showPill('正在加载更多…', {
            spinner: true,
            timeout: 15000,
            action: { text: '取消', onClick: () => { cancelled = true; toast('已取消这次加载'); } },
        });
        generateSocial(appId, { persist: false })
            .then(next => {
                if (cancelled) return;
                if (replace) {
                    const fresh = Array.isArray(next) ? [...next] : [];
                    const ids = new Set(fresh.map(imgKey));
                    for (const old of items) {
                        if (!old.favorited && !old.liked) continue;
                        if (ids.has(imgKey(old))) Object.assign(fresh.find(post => imgKey(post) === imgKey(old)), { favorited: old.favorited, liked: old.liked });
                        else fresh.push(old);
                    }
                    try { setFeed(appId, fresh); } catch { /* ignore */ }
                    render(fresh);
                    toast('已重新生成 ' + fresh.length + ' 条');
                    return;
                }
                // 追加，不覆盖：原来刷出来的帖子一条不删
                const seen = new Set(items.map(item => item && (item.id || item.title || item.text)));
                const added = (Array.isArray(next) ? next : []).filter(item => {
                    const key = item && (item.id || item.title || item.text);
                    if (!key || seen.has(key)) return false;
                    seen.add(key);
                    return true;
                });
                const merged = [...items, ...added];
                try { setFeed(appId, merged); } catch { /* ignore */ }
                render(merged);
                toast('又来了 ' + added.length + ' 条');
            })
            .catch(error => {
                if (cancelled) return;
                toast(friendlyError(error), 3200);
                // 模型不通时也补几条本地内容，别让"加载更多"毫无反应
                const fallback = config.fallback(feedContext());
                const seen = new Set(items.map(item => item && (item.id || item.title || item.text)));
                const added = (Array.isArray(fallback) ? fallback : []).filter(item => {
                    const key = item && (item.id || item.title || item.text);
                    if (!key || seen.has(key)) return false;
                    seen.add(key);
                    return true;
                });
                if (added.length) {
                    const merged = [...items, ...added];
                    try { setFeed(appId, merged); } catch { /* ignore */ }
                    render(merged);
                }
            })
            .finally(() => {
                try { pill.close(); } catch { /* ignore */ }
                loading = false;
            });
    }

    const cached = getFeed(appId);
    if (cached?.items) render(cached.items);
    else {
        render(config.fallback(feedContext()));
        generateSocial(appId, { persist: false }).then(next => {
            if (getFeed(appId)) return;
            setFeed(appId, next);
            render(next);
        }).catch(error => toast(friendlyError(error), 3000));
    }
    bindAutoMore(body, () => socTab === 'feed' && refresh('append'));
    return { refresh: () => render(items), destroy: () => {stopReels?.();window.removeEventListener('mp-image', applyImages);} };
}