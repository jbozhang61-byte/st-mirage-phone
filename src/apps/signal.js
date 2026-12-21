import { discussion } from './discussion.js';
/** Signal：端到端加密的聊天列表 + 整页对话。 */
import { h, icon, avatar } from '../render.js';
import { getCast, getFeed, setFeed } from '../store.js';
import { characterAvatar } from '../st.js';
import { openGroupCreate, generateMore } from '../groupgen.js';
import { groupSheet } from './group-sheet.js';
import { generateSignal } from '../storyseed.js';
import { replyInChat } from '../ai.js';

export function mountSignal(host, { nav }) {
    const body = h('div', { class: 'mp-sg__body' });
    const el = h('div', { class: 'mp-sg' },
        h('div', { class: 'mp-nav' },
            h('button', { class: 'mp-nav__btn', type: 'button', 'aria-label': '返回', onclick: () => nav.home() }, icon('back')),
            h('div', { class: 'mp-nav__title' }, 'Signal', h('small', { text: '模拟会话' })),
            h('button', { class: 'mp-nav__btn', type: 'button', 'aria-label': '新建群组', onclick: () => createGroup() }, icon('plus')),
            h('button', { class: 'mp-nav__btn', type: 'button', 'aria-label': '刷新', onclick: () => render() }, icon('refresh')),
        ),
        body,
    );
    const find = h('input', { class: 'mp-inbox-find', type: 'search', placeholder: '搜索联系人和消息', oninput: () => render() });
    el.insertBefore(find, body);
    host.appendChild(el);
    const hadCache = !!getFeed('signal')?.items;
    if (!hadCache) {
        generateSignal().then(chats => {
            if (chats.length) { setFeed('signal', chats); render(); }
        }).catch(() => {});
    }

    function load() {
        const cached = getFeed('signal')?.items;
        if (cached?.length) return { chats: cached };
        const cast = getCast();
        const chats = cast.slice(0, 8).map((person, index) => ({
            id: 'sg-' + index,
            name: person.name,
            group: false,
            unread: index < 2 ? 1 + index : 0,
            preview: index === 0 ? '到家了吗？' : '这条消息不会离开这部手机。',
            time: index === 0 ? '刚刚' : index + ' 小时前',
            messages: [],
        }));
        chats.unshift({ id: 'sg-note', name: 'Note to Self', group: false, unread: 0, preview: '只属于自己的备忘', time: '昨天', messages: [] });
        if (!chats.some(chat => chat.id !== 'sg-note')) {
            chats.push({ id: 'sg-0', name: '旧城的人', group: false, unread: 1, preview: '在吗？', time: '刚刚', messages: [] });
        }
        setFeed('signal', chats);
        return { chats };
    }

    function createGroup() {
        openGroupCreate({
            title: '新建群组', kind: 'signal',
            onCreate: ({ name, style, data: generated }) => {
                const data = load();
                const messages = (generated.messages || []).slice(0, 10).map(message => ({
                    name: String(message.author || message.name || '网友').slice(0, 24),
                    text: String(message.text || '').slice(0, 240),
                    mine: false,
                }));
                data.chats.unshift({
                    id: 'sg-' + Date.now().toString(36), name, style, group: true,
                    members: getCast().length + 1, unread: 0,
                    preview: messages[messages.length - 1]?.text || '群组已创建',
                    time: '刚刚', messages,
                });
                setFeed('signal', data.chats);
                render();
            },
        });
    }

    function render() {
        const data = load();
        body.innerHTML = '';
        body.appendChild(h('div', { class: 'mp-sg__hint' }, icon('lock'), '模拟会话 · 回复由当前 AI 服务生成'));
        const q = find.value.trim().toLowerCase();
        const shown = data.chats.filter(chat => [chat.name, chat.preview, ...(chat.messages || []).map(m => m.text)].join(' ').toLowerCase().includes(q));
        for (const chat of shown) {
            body.appendChild(h('button', {
                type: 'button', class: 'mp-sg__row',
                onclick: () => openChat(chat),
            },
                avatar({ name: chat.name, src: characterAvatar(chat.name), size: 46 }),
                h('div', { class: 'mp-sg__main' },
                    h('div', { class: 'mp-sg__top' }, h('b', { text: chat.name }), h('span', { text: chat.time })),
                    h('div', { class: 'mp-sg__preview', text: chat.preview }),
                ),
                chat.unread ? h('span', { class: 'mp-sg__badge', text: String(chat.unread) }) : null,
            ));
        }
        if (!shown.length) body.appendChild(h('div', { class: 'mp-empty__text', text: q ? '没有匹配的会话' : '还没有对话。先去通讯录找人。' }));
    }

    function openChat(chat) {
        const screen = document.querySelector('.mp-screen');
        if (!screen) return;
        const chip = document.querySelector('.mp-backchip');
        if (chip) chip.style.display = 'none';
        const close = () => {
            page.classList.add('is-closing');
            setTimeout(() => { page.remove(); if (chip) chip.style.display = ''; }, 220);
        };
        const messages = chat.messages?.length ? chat.messages : [
            { mine: false, text: chat.preview || '在吗？' },
            { mine: true, text: '在。' },
            { mine: false, text: '那就好。' },
        ];
        const list = h('div', { class: 'mp-sg__msgs' });
        const draw = () => {
            list.innerHTML = '';
            for (const line of messages) list.appendChild(h('div', {
                class: 'mp-sg__bubble' + (line.mine ? ' mine' : ''),
                onclick: () => {
                    if (line.mine) return;
                    input.value = '> ' + (chat.name || '对方') + '：' + String(line.text || '').slice(0, 60) + '\n';
                    input.focus?.();
                },
            },
                line.name && !line.mine ? h('span', { class: 'mp-sg__bname', text: line.name }) : null,
                line.text,
            ));
            list.scrollTop = list.scrollHeight;
        };
        draw();
        const input = h('input', { class: 'mp-cm__input', type: 'text', placeholder: '加密消息…' });
        const saveChat = () => {
            const stored = getFeed('signal')?.items;
            if (stored) setFeed('signal', stored.map(item => item.id === chat.id ? chat : item));
        };
        if (chat.group) chat.messages = messages;
        const group = chat.group && discussion(chat,chat,'signal',()=>list.isConnected,line=>{
            if(line){chat.preview=line.text;chat.time=line.time;}
            saveChat(); if(list.isConnected) draw();
        });
        const send = async raw => {
            const text = String(raw ?? input.value).trim();
            if (!text) return;
            messages.push({ mine: true, text });
            chat.messages = messages;
            chat.preview = text;
            chat.time = '刚刚';
            chat.unread = 0;
            input.value = '';
            draw();
            saveChat();
            if (group) { group.reply(); return; }
            // 对方回一句（以前发完永远没人理）
            try {
                const reply = await replyInChat({ app: 'Signal', chat, messages });
                if (reply) {
                    messages.push({ mine: false, name: chat.name, text: reply });
                    chat.messages = messages;
                    chat.preview = reply;
                    draw();
                    saveChat();
                }
            } catch { /* ignore */ }
        };
        const more = async mode => {
            if (!chat.group) return;
            toast(mode === 'replace' ? '正在重新生成…' : '正在追加…');
            try {
                const result = await generateMore({ kind: 'signal', name: chat.name, style: chat.style || '', count: 5 });
                const list = (result.messages || []).map(message => ({
                    name: String(message.author || message.name || '网友').slice(0, 24),
                    text: String(message.text || '').slice(0, 240),
                    mine: false,
                }));
                if (!list.length) { toast('这次没有生成出内容'); return; }
                if (mode === 'replace') messages.length = 0;
                messages.push(...list);
                chat.messages = messages;
                chat.preview = messages[messages.length - 1]?.text || chat.preview;
                chat.time = '刚刚';
                const stored = getFeed('signal')?.items;
                if (stored) setFeed('signal', stored.map(item => item.id === chat.id ? chat : item));
                draw();
                toast(mode === 'replace' ? '已重新生成' : '已追加');
            } catch (error) {
                toast(String(error?.message || '生成失败'), 3000);
            }
        };
        /** Signal 群设置：群名 / 公告 / 成员。 */
        function openSgGroup() {
            const cast = getCast().map(person => person.name).filter(Boolean);
            if (!Array.isArray(chat.memberList) || !chat.memberList.length) {
                chat.memberList = cast.slice(0, 6);
                if (!chat.memberList.length) chat.memberList = [chat.name];
            }
            groupSheet({
                title: '群聊设置 · ' + chat.name,
                name: chat.name,
                notice: chat.notice || '',
                members: chat.memberList,
                onSave: saved => {
                    chat.name = saved.name || chat.name;
                    chat.notice = saved.notice;
                    chat.memberList = saved.members;
                    const stored = getFeed('signal')?.items;
                    if (stored) setFeed('signal', stored.map(item => item.id === chat.id ? chat : item));
                    page.remove();
                    setTimeout(() => openChat(chat), 60);
                },
            });
        }

        const page = h('div', { class: 'mp-sg-page' },
            h('div', { class: 'mp-sg-page__bar' },
                h('button', { type: 'button', class: 'mp-sg-page__back', onclick: close }, icon('back')),
                h('div', {
                    onclick: () => { if (chat.group) openSgGroup(); },
                }, h('div', { class: 'mp-sg-page__title', text: chat.name }), h('div', { class: 'mp-sg-page__sub', text: chat.group ? '模拟群聊 · ' + (chat.style || '群组') : '模拟会话' })),
                chat.group ? h('div', { class: 'mp-sg-page__actions' },
                    h('button', { type: 'button', class: 'mp-sg-page__more', text: '重新生成', onclick: () => more('replace') }),
                    h('button', { type: 'button', class: 'mp-sg-page__more', text: '追加', onclick: () => more('append') }),
                ) : null,
            ),
            chat.notice ? h('div', { class: 'mp-conv__notice', onclick: () => openSgGroup() },
                h('span', { class: 'mp-conv__notice-text', text: chat.notice })) : null,
            h('div', { class: 'mp-sg-page__scroll' }, list),
            h('div', { class: 'mp-tg__media' },
                h('button', { type: 'button', class: 'mp-chip', text: '表情', onclick: () => {
                    input.value += ['🙂', '😂', '😭', '🥺', '👀', '👍'][Math.floor(Math.random() * 6)];
                    input.focus?.();
                } }),
                h('button', { type: 'button', class: 'mp-chip', text: '图片', onclick: () => send('📷 [图片] 随手拍的一张') }),
                h('button', { type: 'button', class: 'mp-chip', text: '视频', onclick: () => send('📹 [视频] 15 秒') }),
            ),
            h('div', { class: 'mp-cm__composer' }, input, h('button', { type: 'button', class: 'mp-cm__send', onclick: () => send() }, '发送')),
        );
        if(group)page.querySelector('.mp-sg-page__bar').after(group.controls);
        screen.appendChild(page);
        setTimeout(() => input.focus?.(), 200);
    }

    render();
    return { refresh: render };
}