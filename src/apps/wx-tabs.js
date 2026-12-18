/** 微信式底部标签栏：微信 / 通讯录 / 发现 / 我 */
import { h, icon } from '../render.js';

const TABS = [
    ['chat', '微信', 'message'],
    ['contacts', '通讯录', 'contacts'],
    ['moments', '发现', 'moments'],
    ['me', '我', 'user'],
];

export function wxTabs(nav, active) {
    return h('nav', { class: 'mp-wx-tabs', 'aria-label': '主要页面' },
        ...TABS.map(([id, label, glyph]) => h('button', {
            type: 'button',
            class: 'mp-wx-tab' + (id === active ? ' is-on' : ''),
            'aria-label': label,
            onclick: () => { if (id !== active) nav.go(id); },
        },
            h('span', { class: 'mp-wx-tab__ico' }, icon(glyph)),
            h('span', { class: 'mp-wx-tab__label', text: label }),
        )),
    );
}
