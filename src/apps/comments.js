/** 评论区：全部由 API 生成，可换风格、可刷新。 */
import { h, icon, avatar, sheet, toast } from '../render.js';
import { getData, getSettings, saveNow } from '../store.js';
import { userName } from '../st.js';
import { generateComments, friendlyError } from '../ai.js';
import { favoriteButton } from '../favorites.js';

function hash(text) {
    let value = 2166136261;
    for (let i = 0; i < text.length; i++) { value ^= text.charCodeAt(i); value = Math.imul(value, 16777619); }
    return value >>> 0;
}

/** 把调用方传进来的平台名换成短 slug，给每个 App 的评论区套自己的皮。 */
export function commentAppSlug(app) {
    const s = String(app || '');
    if (s.includes('微博')) return 'weibo';
    if (s.includes('小红书')) return 'xhs';
    if (s.includes('抖音')) return 'tiktok';
    if (s.includes('哔哩')) return 'bili';
    if (s === 'X' || s.includes('Twitter')) return 'x';
    if (s.includes('Instagram')) return 'instagram';
    if (s.includes('YouTube')) return 'youtube';
    if (s.includes('Reddit')) return 'reddit';
    if (s.includes('知乎')) return 'zhihu';
    if (s.includes('Quora')) return 'quora';
    if (s.includes('贴吧')) return 'tieba';
    if (s.includes('Facebook')) return 'facebook';
    if (s.includes('Patreon')) return 'patreon';
    if (s.includes('朋友圈')) return 'moments';
    return 'generic';
}

export function createComments(item, app = '评论') {
    const style = getSettings().ai?.commentStyle || '真实网友';
    const baseKey = 'c_' + hash(app + '|' + style + '|' + String(item.id || item.title || item.text || '')).toString(36);
    const slug = commentAppSlug(app);
    let comments = [];
    let loading = false;
    let error = '';

    let quoter = null;
    const head = h('div', { class: 'mp-cm__head' });
    const list = h('div', { class: 'mp-cm__list' });
    const refresh = h('button', { type: 'button', class: 'mp-cm__refresh', 'aria-label': '换一批评论' }, icon('refresh'));
    const star = favoriteButton({ app, item, extra: { title: item.title || '', body: item.text || '' } });
    const root = h('div', { class: 'mp-cm', 'data-app': slug }, head, list);

    function key() { return baseKey; }

    function persist() {
        const data = getData();
        data.comments = data.comments || {};
        data.comments[key()] = comments.map(entry => ({
            ...entry,
            replies: Array.isArray(entry.replies) ? entry.replies.map(reply => ({ ...reply })) : [],
        }));
        saveNow('data');
    }

    function draw() {
        head.innerHTML = '';
        head.append(h('span', { text: (app ? app + ' · ' : '') + (loading ? '正在生成评论…' : error ? '评论生成失败' : comments.length + ' 条评论') }), star, refresh);
        list.innerHTML = '';
        if (loading) {
            list.appendChild(h('div', { class: 'mp-cm__state' }, h('span', { class: 'mp-cm__dots' }, h('i'), h('i'), h('i')), '正在让模型写评论…'));
            return;
        }
        if (error) {
            list.appendChild(h('div', { class: 'mp-cm__state' }, h('span', { text: error }), h('button', { type: 'button', class: 'mp-cm__retry', text: '重试', onclick: () => load(true) })));
            return;
        }
        for (const comment of comments) {
            const liked = !!comment.liked;
            const count = Math.max(0, Number(comment.likes) || 0) + (liked ? 1 : 0);
            const replies = Array.isArray(comment.replies) ? comment.replies.filter(reply => reply && String(reply.text || '').trim()) : [];
            const when = String(comment.time || '刚刚');
            const place = comment.ip ? ' · ' + comment.ip : '';
            list.appendChild(h('div', { class: 'mp-cm__row' + (liked ? ' is-liked' : '') },
                avatar({ name: comment.name, size: 34 }),
                h('div', { class: 'mp-cm__main' },
                    h('div', { class: 'mp-cm__top' },
                        h('span', { class: 'mp-cm__name', text: comment.name }),
                        comment.handle ? h('span', { class: 'mp-cm__handle', text: comment.handle }) : null),
                    h('div', { class: 'mp-cm__text', text: comment.text }),
                    h('div', { class: 'mp-cm__meta' }, h('span', { text: when + place + ' · ' }),
                        h('button', {
                            type: 'button', class: 'mp-cm__reply', text: '回复',
                            onclick: () => {
                                const quote = '> ' + comment.name + '：' + String(comment.text || '').slice(0, 60) + '\n';
                                if (quoter) quoter(quote);
                                else toast('这个页面的输入框没接上');
                            },
                        })),
                    replies.length ? h('div', { class: 'mp-cm__replies' },
                        ...replies.map(reply => h('div', { class: 'mp-cm__replyline' },
                            h('b', { text: reply.name || '网友' }),
                            h('span', { text: '：' + reply.text }),
                            reply.likes ? h('span', { class: 'mp-cm__rlikes', text: ' ♡ ' + reply.likes }) : null)),
                    ) : null,
                ),
                h('button', {
                    type: 'button', class: 'mp-cm__like' + (liked ? ' on' : ''), 'aria-label': '赞', 'aria-pressed': String(liked),
                    onclick: () => { comment.liked = !comment.liked; persist(); draw(); },
                }, icon('heart'), String(count)),
            ));
        }
    }

    async function load(force = false) {
        if (loading) return;
        if (!force) {
            const cached = getData().comments?.[key()];
            if (Array.isArray(cached) && cached.length) { comments = cached; draw(); return; }
        }
        loading = true;
        error = '';
        draw();
        try {
            const next = await generateComments(item, app);
            comments = next;
            persist();
        } catch (err) {
            error = friendlyError(err);
        } finally {
            loading = false;
            draw();
        }
    }

    refresh.addEventListener('click', () => load(true));
    draw();
    load();

    return {
        el: root,
        setQuoter: fn => { quoter = typeof fn === 'function' ? fn : null; },
        refresh: () => load(true),
        add: text => {
            const value = String(text || '').trim();
            if (!value) return false;
            comments.unshift({ name: userName() || '我', text: value, likes: 0, time: '刚刚', mine: true, replies: [] });
            persist();
            draw();
            return true;
        },
    };
}

export function openComments(item, app = '评论') {
    const panel = createComments(item, app);
    const input = h('input', { type: 'text', placeholder: '说点什么…', class: 'mp-cm__input' });
    panel.setQuoter?.(quote => { input.value = quote; input.focus?.(); });
    const send = () => {
        const text = input.value.trim();
        if (!text) return;
        panel.add(text);
        input.value = '';
    };
    const dlg = sheet({ title: '评论', content: h('div', {}, panel.el, h('div', { class: 'mp-cm__composer' }, input, h('button', { type: 'button', class: 'mp-cm__send', onclick: send }, '发送'))) });
    dlg.el.classList.add('mp-cm-sheet');
    dlg.el.setAttribute('data-app', commentAppSlug(app));
    setTimeout(() => input.focus?.(), 200);
}
