import { searchable, words } from './people-search.js';
/** 心：主要人物的关系、亲密偏好、穿着与边界。 */
import { h, icon, avatar, sheet, toast } from '../render.js';
import { getCast, getFeed, setFeed, getData, saveNow, getSelfProfile, saveSelfProfile } from '../store.js';
import { generateText, importantStoryContext, memoryContext, currentCharacter, personaDescription, userName } from '../st.js';
import { extractJson } from '../prompts.js';
import { difficultyOf, sortByDifficulty, canTake } from '../difficulty.js';
import { powerOf, statsOf, charmOf, POWER_DIMS } from '../power.js';

const STAGES = ['陌生', '认识', '互有好感', '暧昧', '恋人', '伴侣'];

function seedFor(person, index) {
    const text = [person.name, person.role, person.relation, person.desc, person.style].join('|');
    let hash = 0;
    for (const ch of text) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
    const stage = STAGES[Math.min(STAGES.length - 1, 1 + (hash % 4))];
    const likes = ['拥抱', '接吻', '深吻', '牵手', '靠肩', '摸头', '耳语', '轻咬', '抚摸', '贴着睡'];
    const sensitive = ['耳后', '颈侧', '锁骨', '胸口', '腰侧', '小腹', '大腿内侧', '私处', '后背', '膝盖'];
    return {
        name: person.name,
        // 身份要带上：攻略难度靠「皇女 / 千金 / 世家」这类词判定特殊档
        role: person.role || '',
        relation: person.relation || '',
        stage,
        affection: 35 + (hash % 60),
        summary: person.desc || person.relation || '在这个世界和你认识的人。',
        likes: ['互有好感', '暧昧', '恋人', '伴侣'].includes(stage)
            ? ['深吻', '抚摸', likes[hash % likes.length], likes[(hash + 2) % likes.length]]
            : [likes[hash % likes.length], likes[(hash + 2) % likes.length], likes[(hash + 4) % likes.length]],
        sensitive: ['互有好感', '暧昧', '恋人', '伴侣'].includes(stage)
            ? ['私处', '大腿内侧', sensitive[hash % sensitive.length], sensitive[(hash + 3) % sensitive.length]]
            : [sensitive[hash % sensitive.length], sensitive[(hash + 3) % sensitive.length], sensitive[(hash + 6) % sensitive.length]],
        outfit: {
            // 角色卡里写过的衣着优先，别再随机生成一套跟卡面不符的
            top: (() => {
                const text = String(person.desc || '') + ' ' + String(person.role || '') + ' ' + String(person.style || '');
                const hit = text.match(/穿(?:着|了)?([^，。；、\n]{2,14})/);
                return hit ? hit[1].trim() : ['旧夹克', '针织衫', '深色衬衫', '长外套'][hash % 4];
            })(),
            bottom: ['深色长裤', '半身裙', '牛仔裤', '工装裤'][(hash >> 1) % 4],
            underwearTop: ['白色棉质内衣', '黑色无痕内衣', '浅灰运动内衣'][(hash >> 2) % 3],
            underwearBottom: ['白色棉质内裤', '黑色无痕内裤', '浅灰平角内裤'][(hash >> 3) % 3],
            stockings: ['没有穿', '黑色连裤袜', '深灰短袜', '白色中筒袜'][(hash >> 4) % 4],
            shoes: ['旧皮靴', '白色运动鞋', '黑色乐福鞋', '帆布鞋'][(hash >> 5) % 4],
            accessories: ['没有特别的', '一条细链', '旧手表', '耳钉'][(hash >> 6) % 4],
        },
        style: ['干净、简单', '偏冷色', '舒服好动', '有点旧但合身'][(hash >> 2) % 4],
        custom: [],
        boundaries: ['不喜欢被突然碰', '不喜欢当众亲密'],
    };
}

export function mountHeart(host, { nav }) {
    const body = h('div', { class: 'mp-heart__body' });
    const el = h('div', { class: 'mp-heart' },
        h('div', { class: 'mp-nav' },
            h('button', { class: 'mp-nav__btn', type: 'button', 'aria-label': '返回', onclick: () => nav.home() }, icon('back')),
            h('div', { class: 'mp-nav__title' }, '心', h('small', { text: 'HEART' })),
            h('button', { class: 'mp-nav__btn', type: 'button', 'aria-label': '重新感受', onclick: () => refresh() }, icon('refresh')),
        ),
        body,
    );
    host.appendChild(el);
    let selected = 0;
    let query='',focusOnly=false,sort='难度',currentName='';
    const options=()=>{
        const data=getData();
        data.appsData ||= {};
        return data.appsData.relationships ||= {stars:[],notes:[]};
    };
    const btn=(text,onclick,on=false)=>h('button',{class:'mp-find-choice'+(on?' on':''),type:'button',text,onclick});
    let busy = false;
    let selfMode = false;
    let pickerDragAt = 0;

    const OUTFIT_FIELDS = [
        ['top', '上衣'], ['bottom', '下装'], ['underwearTop', '内衣'],
        ['underwearBottom', '内裤'], ['stockings', '丝袜'], ['shoes', '鞋子'], ['accessories', '配饰'],
    ];

    function normalizeOutfit(outfit, fallback) {
        if (outfit && typeof outfit === 'object') {
            const merged = {};
            for (const [key] of OUTFIT_FIELDS) merged[key] = String(outfit[key] || fallback.outfit[key] || '').slice(0, 40);
            return merged;
        }
        if (typeof outfit === 'string' && outfit.trim()) {
            return { ...fallback.outfit, top: outfit.trim().slice(0, 40) };
        }
        return { ...fallback.outfit };
    }

    function load() {
        const cached = getFeed('heart')?.items;
        const cast = getCast();
        return cast.map((person, i) => {
            const seed = seedFor(person, i);
            const match=getData().spark?.matches?.find(m=>m.name===person.name);
            if(match)seed.stage=match.stage;
            const item = cached?.find(entry => entry.name === person.name);
            if (!item) return { ...seed, estimated: true };
            return { ...seed, ...item, outfit: normalizeOutfit(item.outfit, seed), custom: Array.isArray(item.custom) ? item.custom : [] };
        });
    }

    function render() {
        // 攻略难度从高到低排，难搞的排前面
        const people = sortByDifficulty(load());
        const settings=options();
        const isStar=p=>settings.stars.includes(p.name);
        if(sort==='好感')people.sort((a,b)=>b.affection-a.affection);
        if(sort==='姓名')people.sort((a,b)=>a.name.localeCompare(b.name,'zh'));
        if(currentName)selected=Math.max(0,people.findIndex(p=>p.name===currentName));
        body.innerHTML = '';
        if (!people.length) {
            renderSelf();
            body.append(h('div',{class:'mp-find-bar'},btn('去相遇寻找',()=>nav.go('spark'))));
            body.appendChild(h('div', { class: 'mp-empty' },
                h('div', { class: 'mp-empty__icon' }, icon('heart')),
                h('div', { class: 'mp-empty__title', text: '还没有可以放进心里的人' }),
                h('div', { class: 'mp-empty__text', text: '先去通讯录「找人物」，再回来。' }),
                h('button', { class: 'mp-btn primary', type: 'button', text: '去通讯录', onclick: () => nav.go('contacts') }),
            ));
            return;
        }
        if (selected >= people.length) selected = 0;
        const find=h('input',{class:'mp-find-input',type:'search',placeholder:'搜姓名、关系阶段、偏好或备注',value:query,oninput:event=>{
            if(event.isComposing)return;
            query=find.value;
            selfMode=false;
            render();
            const next=body.querySelector('.mp-find-input');
            next.focus({preventScroll:true});next.setSelectionRange(query.length,query.length);
        }});
        body.append(find,h('div',{class:'mp-find-bar'},
            btn('重点关注',()=>{focusOnly=!focusOnly;selfMode=false;render();},focusOnly),
            ...['难度','好感','姓名'].map(mode=>btn(mode,()=>{sort=mode;render();},sort===mode))));
        const terms=words(query);
        const visible=people.filter(p=>(!focusOnly||isStar(p))&&terms.every(t=>searchable({...p,desc:[p.likes,settings.notes.find(n=>n.name===p.name)?.text]}).includes(t)));
        if(visible.length&&!visible.includes(people[selected]))selected=people.indexOf(visible[0]);
        const picker = h('div', { class: 'mp-heart__picker' });
        picker.appendChild(h('button', {
            type: 'button', class: 'mp-heart__pick' + (selfMode ? ' on' : ''),
            onclick: () => { if (Date.now() - pickerDragAt < 300) return; selfMode = true; render(); },
        }, avatar({ name: userName() || '我', size: 42 }), h('span', { text: '我' })));
        people.forEach((person, index) => {
            if(!visible.includes(person))return;
            const diff = difficultyOf(person);
            picker.appendChild(h('button', {
                type: 'button', class: 'mp-heart__pick' + (!selfMode && index === selected ? ' on' : ''),
                onclick: () => { if (Date.now() - pickerDragAt < 300) return; selected = index; currentName=person.name; selfMode = false; render(); },
            }, avatar({ name: person.name, size: 42 }), h('span', { text: person.name }),
                h('span', { class: 'mp-heart__pickdiff is-' + diff.key, title: '攻略难度 ' + diff.score + ' / 100' + (diff.special ? '（' + diff.special + '）' : ''), text: diff.label })));
        });
        enablePickerDrag(picker);
        body.appendChild(picker);

        if (selfMode) {
            renderSelf();
            return;
        }

        if(!visible.length){
            body.append(h('p',{class:'mp-find-status',text:'没有符合条件的人'}),btn('显示全部',()=>{query='';focusOnly=false;render();}));
            return;
        }
        const person=people[selected];
        currentName=person.name;
        const note=settings.notes.find(n=>n.name===person.name)?.text||'';
        const matched=getData().spark?.matches?.find(m=>m.name===person.name);
        if(matched)body.append(h('div',{class:'mp-find-status',text:'相遇 · '+matched.stage+' · 已约会 '+(matched.dates?.length||0)+' 次'}));
        body.append(h('div',{class:'mp-find-bar'},
            btn(isStar(person)?'★ 已关注':'☆ 重点关注',()=>{
                settings.stars=isStar(person)?settings.stars.filter(n=>n!==person.name):[person.name,...settings.stars];
                saveNow('data');render();
            },isStar(person)),
            btn('写备注',()=>{
                const input=h('textarea',{class:'mp-input',maxlength:500,rows:4,placeholder:'想记住的事'});
                input.value=note;
                const dialog=sheet({title:person.name+' · 私人备注',content:input,actions:h('button',{class:'mp-btn primary small',text:'保存',onclick:()=>{
                    settings.notes=settings.notes.filter(n=>n.name!==person.name);
                    if(input.value.trim())settings.notes.push({name:person.name,text:input.value.trim()});
                    saveNow('data');dialog.close();render();
                }})});
            }),btn('在相遇中查看',()=>{
                const data=getData();
                data.spark.description=person.name;
                data.spark.ageFilter='all';
                const prefs=data.appsData.encounter ||= {saved:[]};
                Object.assign(prefs,{mode:'local',required:'',excluded:''});
                saveNow('data');nav.go('spark',{person:person.name});
            })));
        if(note)body.append(h('div',{class:'mp-person-note',text:note}));
        requestAnimationFrame(()=>picker.querySelector('.on')?.scrollIntoView({block:'nearest',inline:'center'}));
        const pct = Math.max(0, Math.min(100, Number(person.affection) || 0));
        const diff = difficultyOf(person);
        body.appendChild(h('div', { class: 'mp-heart__card' },
            h('div', { class: 'mp-heart__top' },
                avatar({ name: person.name, size: 56 }),
                h('div', { class: 'mp-heart__id' },
                    h('div', { class: 'mp-heart__name' }, person.name,
                        h('span', { class: 'mp-heart__stage', text: person.stage || '认识' }),
                        h('span', {
                            class: 'mp-heart__diff is-' + diff.key,
                            title: '攻略难度 ' + diff.score + ' / 100',
                            text: '攻略难度 · ' + diff.label + (diff.special ? ' · ' + diff.special : '') + ' ' + diff.score,
                        })),
                    h('div', { class: 'mp-heart__summary', text: person.summary || '' }),
                ),
            ),
            h('div', { class: 'mp-heart__meter' },
                h('div', { class: 'mp-heart__meterhead' }, h('span', { text: person.estimated ? '好感（初始估计）' : '好感' }), h('b', { text: pct + '%' })),
                h('div', { class: 'mp-heart__bar' }, h('i', { style: { width: pct + '%' } })),
            ),
        ));

        body.appendChild(powerBlock(powerOf(person), { title: '攻略力' }));
        body.appendChild(h('div', { class: 'mp-heart__meter' },
            h('div', { class: 'mp-heart__meterhead' }, h('span', { text: '魅力' }), h('b', { text: String(charmOf(person)) })),
            h('div', { class: 'mp-heart__bar' }, h('i', { style: { width: Math.min(100, charmOf(person)) + '%' } })),
        ));
        body.appendChild(verdictLine(person));

        body.appendChild(section('喜欢怎样靠近', [...new Set(person.likes || [])].map(item => chip(item, 'heart'))));
        body.appendChild(section('敏感的地方', [...new Set(person.sensitive || [])].map(item => chip(item, 'sparkle'))));
        const wearRows = OUTFIT_FIELDS
            .filter(([key]) => person.outfit?.[key])
            .map(([key, label]) => h('div', { class: 'mp-heart__wear' },
                h('span', { class: 'mp-heart__wearlabel', text: label }),
                h('b', { text: person.outfit[key] }),
            ));
        wearRows.push(h('div', { class: 'mp-heart__wear is-style' }, icon('star'), h('div', {}, h('b', { text: person.style || '还没有记' }), h('span', { text: '喜欢的风格' }))));
        body.appendChild(section('今天穿着', wearRows, true));
        const custom = Array.isArray(person.custom) ? person.custom : [];
        const customChips = custom.map(tag => h('span', { class: 'mp-heart__chip is-custom' },
            tag,
            h('button', { type: 'button', class: 'mp-heart__chipdel', 'aria-label': '删除', onclick: event => { event.stopPropagation(); removeCustom(people, person, tag); } }, '×'),
        ));
        customChips.push(h('button', { type: 'button', class: 'mp-heart__chip is-add', onclick: () => addCustom(people, person) }, '+ 自定义'));
        body.appendChild(section('自定义标签', customChips));
        if (person.boundaries?.length) body.appendChild(section('边界', person.boundaries.map(item => chip(item, 'lock'))));
        body.appendChild(h('div', { class: 'mp-heart__note', text: '角色均为成年人；这里只记录双方自愿的部分，不舒服就直接说。' }));
    }

    /** 攻略力：总分 + 四项条。自己的那张卡多一个「作弊」按钮。 */
    function powerBlock(power, { title = '攻略力', actions = null } = {}) {
        return h('div', { class: 'mp-heart__power' },
            h('div', { class: 'mp-power__head' },
                h('span', { class: 'mp-power__title', text: title }),
                h('b', { class: 'mp-power__score', text: String(power.score) }),
                h('span', { class: 'mp-power__grade', text: power.grade }),
                power.cheated ? h('span', { class: 'mp-power__cheat', text: '已开挂' }) : null,
                actions,
            ),
            h('div', { class: 'mp-power__rows' }, ...power.rows.map(row => h('div', { class: 'mp-power__row' },
                h('span', { class: 'mp-power__label', text: row.label }),
                h('div', { class: 'mp-power__bar' }, h('i', { style: { width: row.value + '%' } })),
                h('span', { class: 'mp-power__val', text: String(row.value) }),
            ))),
        );
    }

    /** 我自己的攻略力总分（含作弊值）。 */
    function myPowerScore() {
        const me = selfProfile();
        return powerOf({ name: userName() || '我', desc: me.personality || '', power: me.power }).score;
    }

    /** 我的攻略力够不够拿下 TA。 */
    function verdictLine(person) {
        const verdict = canTake(myPowerScore(), person);
        return h('div', { class: 'mp-power__verdict' + (verdict.ok ? ' is-ok' : ' is-short') },
            h('span', { class: 'mp-power__mine', text: '我的攻略力 ' + verdict.mine }),
            h('b', { text: verdict.ok ? '拿得下' : '还差 ' + verdict.gap }),
            h('span', { class: 'mp-power__need', text: '需要 ' + verdict.need }),
        );
    }

    function section(title, children, plain = false) {
        return h('div', { class: 'mp-heart__section' },
            h('div', { class: 'mp-heart__label', text: title }),
            h('div', { class: plain ? 'mp-heart__list' : 'mp-heart__chips' }, ...children),
        );
    }

    function chip(text, iconName) {
        return h('span', { class: 'mp-heart__chip' + (iconName === 'lock' ? ' is-boundary' : '') }, icon(iconName), text);
    }

    function selfProfile() {
        // 全局的：换聊天、换角色卡都不会清空（作弊值也在这里面）
        const me = getSelfProfile();
        if (!me.personality) me.personality = personaDescription().trim().slice(0, 300);
        return me;
    }

    function enablePickerDrag(el) {
        let drag = null;
        // 只有真的拖动了才 pointer capture。一下 pointerdown 就 capture 的话，Chrome 会把
        // pointerup/click 改派到容器上，按钮自己的 onclick 永远收不到（点了没反应）。
        el.addEventListener('pointerdown', event => {
            if (event.button !== 0) return;
            drag = { id: event.pointerId, x: event.clientX, left: el.scrollLeft, moved: false };
        });
        el.addEventListener('pointermove', event => {
            if (!drag || event.pointerId !== drag.id) return;
            const dx = event.clientX - drag.x;
            if (!drag.moved && Math.abs(dx) < 4) return;
            if (!drag.moved) {
                drag.moved = true;
                try { el.setPointerCapture?.(event.pointerId); } catch { /* ignore */ }
            }
            el.scrollLeft = drag.left - dx;
            event.preventDefault();
        });
        const end = () => {
            if (!drag) return;
            if (drag.moved) pickerDragAt = Date.now();
            drag = null;
        };
        el.addEventListener('pointerup', end);
        el.addEventListener('pointercancel', end);
        el.addEventListener('dragstart', event => event.preventDefault());
    }

    function renderSelf() {
        const me = selfProfile();
        const edit = h('button', { type: 'button', class: 'mp-heart__edit', onclick: () => editSelf() }, icon('edit'), '编辑');
        body.appendChild(h('div', { class: 'mp-heart__card' },
            h('div', { class: 'mp-heart__top' },
                avatar({ name: userName() || '我', size: 56 }),
                h('div', { class: 'mp-heart__id' },
                    h('div', { class: 'mp-heart__name' }, userName() || '我', h('span', { class: 'mp-heart__stage', text: '我自己' })),
                    h('div', { class: 'mp-heart__summary', text: me.personality || '在酒馆人设里写下你自己。' }),
                ),
            ),
            h('div', { class: 'mp-heart__selfedit' }, edit),
        ));
        body.appendChild(powerBlock(powerOf({ name: userName() || '我', desc: me.personality || '', power: me.power }), {
            title: '我的攻略力',
            actions: h('button', { type: 'button', class: 'mp-heart__cheat', onclick: () => cheatSelf() }, '作弊'),
        }));
        const myCharm = charmOf({ name: userName() || '我', power: me.power });
        body.appendChild(h('div', { class: 'mp-heart__meter' },
            h('div', { class: 'mp-heart__meterhead' }, h('span', { text: '我的魅力' }), h('b', { text: String(myCharm) })),
            h('div', { class: 'mp-heart__bar' }, h('i', { style: { width: Math.min(100, myCharm) + '%' } })),
        ));
        const lines = [
            ['颜值', me.appearance],
            ['性格', me.personality],
            ['身体', me.body],
            ['家世', me.family],
        ].filter(([, value]) => value);
        for (const [label, value] of lines) {
            body.appendChild(h('div', { class: 'mp-heart__selfrow' }, h('span', { text: label }), h('div', { text: value })));
        }
        for (const [label, list] of [['喜爱', me.likes], ['厌恶', me.dislikes], ['自定义', me.custom]]) {
            if (!Array.isArray(list) || !list.length) continue;
            body.appendChild(section(label, list.map(item => chip(item, label === '厌恶' ? 'lock' : 'heart'))));
        }
        if (!lines.length && !me.likes?.length) {
            body.appendChild(h('div', { class: 'mp-st-hint', text: '点「编辑」写下你的样子、性格、身体、家世和喜恶。' }));
        }
        body.appendChild(h('div', { class: 'mp-heart__note', text: '这部分只用于酒馆生成时参考，不会写进正文。' }));
    }

    /** 作弊：直接改自己的四项，存进 heartSelf.power。 */
    function cheatSelf() {
        const me = selfProfile();
        const seedPerson = { name: userName() || '我', desc: me.personality || '', power: me.power };
        const current = statsOf(seedPerson);
        const inputs = {};
        // 不封顶：想填 9999 就 9999
        const rows = POWER_DIMS.map(dim => {
            const input = h('input', {
                class: 'mp-input mp-power__num', type: 'number', inputmode: 'numeric',
                min: '1', max: '9999', step: '10', value: String(current[dim.key]),
            });
            inputs[dim.key] = input;
            return h('div', { class: 'mp-power__edit' }, h('label', { text: dim.label }), input);
        });
        const charmInput = h('input', {
            class: 'mp-input mp-power__num', type: 'number', inputmode: 'numeric',
            min: '1', max: '9999', step: '10',
            value: String(charmOf({ name: userName() || '我', power: me.power })),
        });
        rows.push(h('div', { class: 'mp-power__edit' }, h('label', { text: '魅力' }), charmInput));
        const fill = amount => {
            for (const dim of POWER_DIMS) inputs[dim.key].value = String(amount);
            charmInput.value = String(amount);
        };
        const dialog = sheet({
            title: '给自己的攻略力开挂',
            content: h('div', { class: 'mp-field-list' },
                h('div', { class: 'mp-power__edits' }, ...rows),
                h('div', { class: 'mp-power__quick' },
                    [100, 999, 9999].map(amount => h('button', {
                        class: 'mp-chip', type: 'button', text: String(amount), onclick: () => fill(amount),
                    }))),
                h('div', { class: 'mp-power__acts' },
                    h('button', { class: 'mp-btn ghost small', type: 'button', text: '一键拉满', onclick: () => fill(9999) }),
                    h('button', { class: 'mp-btn ghost small', type: 'button', text: '还原', onclick: () => {
                        const self = selfProfile();
                        delete self.power;
                        saveSelfProfile(self);
                        dialog.close();
                        render();
                    } }),
                    h('button', { class: 'mp-btn primary small', type: 'button', text: '保存', onclick: () => {
                        const self = selfProfile();
                        self.power = {};
                        for (const dim of POWER_DIMS) {
                            const raw = Math.round(Number(inputs[dim.key].value) || 1);
                            self.power[dim.key] = Math.max(1, Math.min(9999, raw));
                        }
                        self.power.charm = Math.max(1, Math.min(9999, Math.round(Number(charmInput.value) || 1)));
                        saveSelfProfile(self);
                        dialog.close();
                        toast('攻略力已更新');
                        render();
                    } }),
                ),
                h('div', { class: 'mp-st-hint', text: '随便填，9999 也行。攻略力高过对方的攻略难度就能拿下，连「禁忌」也一样。只影响「心」里的显示，不写进正文。' }),
            ),
        });
        return dialog;
    }

    function editSelf() {
        const me = selfProfile();
        const appearance = h('input', { class: 'mp-input', type: 'text', value: me.appearance || '', placeholder: '例如：清秀、偏冷、笑起来很软' });
        const personality = h('textarea', { class: 'mp-input', rows: '3', placeholder: '性格、说话方式' });
        personality.value = me.personality || '';
        const bodyText = h('textarea', { class: 'mp-input', rows: '2', placeholder: '身高、体型、身上的特征' });
        bodyText.value = me.body || '';
        const family = h('input', { class: 'mp-input', type: 'text', value: me.family || '', placeholder: '家世、住在哪里、做什么' });
        const likes = h('input', { class: 'mp-input', type: 'text', value: (me.likes || []).join('、'), placeholder: '用顿号或逗号分隔' });
        const dislikes = h('input', { class: 'mp-input', type: 'text', value: (me.dislikes || []).join('、'), placeholder: '用顿号或逗号分隔' });
        const custom = h('input', { class: 'mp-input', type: 'text', value: (me.custom || []).join('、'), placeholder: '自定义标签' });
        const split = value => String(value || '').split(/[、,，\s]+/).map(item => item.trim()).filter(Boolean).slice(0, 12);
        const dialog = sheet({
            title: '编辑我自己',
            content: h('div', { class: 'mp-field-list' },
                h('div', {}, h('label', { text: '颜值' }), appearance),
                h('div', {}, h('label', { text: '性格' }), personality),
                h('div', {}, h('label', { text: '身体' }), bodyText),
                h('div', {}, h('label', { text: '家世' }), family),
                h('div', {}, h('label', { text: '喜爱' }), likes),
                h('div', {}, h('label', { text: '厌恶' }), dislikes),
                h('div', {}, h('label', { text: '自定义' }), custom),
            ),
            actions: h('button', {
                class: 'mp-btn primary small', type: 'button', text: '保存',
                onclick: () => {
                    saveSelfProfile({
                        ...me,
                        appearance: appearance.value.trim().slice(0, 80),
                        personality: personality.value.trim().slice(0, 300),
                        body: bodyText.value.trim().slice(0, 200),
                        family: family.value.trim().slice(0, 120),
                        likes: split(likes.value), dislikes: split(dislikes.value), custom: split(custom.value),
                        power: me.power,   // 作弊出来的攻略力别被编辑资料冲掉
                    });
                    dialog.close();
                    render();
                },
            }),
        });
    }

    function persistProfiles(people) {
        setFeed('heart', people.map(person => ({ ...person })));
    }

    function addCustom(people, person) {
        const input = h('input', { class: 'mp-input', type: 'text', placeholder: '例如：怕痒 / 喜欢被夸 / 锁骨' });
        const dialog = sheet({
            title: '添加自定义标签',
            content: h('div', { class: 'mp-field-list' }, input),
            actions: h('button', {
                class: 'mp-btn primary small', type: 'button', text: '添加',
                onclick: () => {
                    const value = input.value.trim();
                    if (!value) return;
                    person.custom = [...new Set([...(person.custom || []), value.slice(0, 20)])];
                    persistProfiles(people);
                    dialog.close();
                    render();
                },
            }),
        });
    }

    function removeCustom(people, person, tag) {
        person.custom = (person.custom || []).filter(item => item !== tag);
        persistProfiles(people);
        render();
    }

    async function refresh() {
        if (busy) return;
        const cast = getCast();
        if (!cast.length) { toast('通讯录里还没有人'); return; }
        busy = true;
        toast('正在重新感受…');
        try {
            const memory = memoryContext(12).map(item => String(item.text || '').slice(0, 600)).filter(Boolean).join('\n');
            const story = importantStoryContext(80, 420).map(line => (line.isUser ? userName() : line.name) + '：' + line.text).join('\n');
            const list = cast.map(person => '- ' + person.name + '：' + [person.role, person.relation, person.desc].filter(Boolean).join(' / ')).join('\n');
            const raw = await generateText({
                system: '你在整理一段故事里主要人物和用户的关系与亲密偏好。只输出 JSON，克制、不写露骨内容。',
                prompt: (memory ? '记忆库 / 摘要：\n' + memory + '\n\n' : '') + '当前聊天：\n' + story + '\n\n人物：\n' + list +
                    '\n\n只输出：{"people":[{"name":"名字","stage":"陌生/认识/互有好感/暧昧/恋人/伴侣","affection":0-100,"summary":"一句关系说明","likes":["拥抱","接吻","牵手"],"sensitive":["耳后","颈侧"],"outfit":"当前穿着","style":"喜欢的穿着风格","boundaries":["不喜欢的事"]}]}',
                length: 1800,
                json: true,
            });
            const json = extractJson(raw);
            const people = Array.isArray(json?.people) ? json.people : [];
            if (!people.length) throw new Error('这次没有读出来');
            const previous = getFeed('heart')?.items || [];
            setFeed('heart', people.map(item => ({
                name: String(item.name || '').slice(0, 30),
                stage: String(item.stage || '认识').slice(0, 12),
                affection: Math.max(0, Math.min(100, Number(item.affection) || 50)),
                summary: String(item.summary || '').slice(0, 120),
                likes: (Array.isArray(item.likes) ? item.likes : []).slice(0, 8).map(x => String(x).slice(0, 12)),
                sensitive: (Array.isArray(item.sensitive) ? item.sensitive : []).slice(0, 8).map(x => String(x).slice(0, 12)),
                outfit: (item.outfit && typeof item.outfit === 'object') ? {
                    top: String(item.outfit.top || '').slice(0, 40),
                    bottom: String(item.outfit.bottom || '').slice(0, 40),
                    underwearTop: String(item.outfit.underwearTop || '').slice(0, 40),
                    underwearBottom: String(item.outfit.underwearBottom || '').slice(0, 40),
                    stockings: String(item.outfit.stockings || '').slice(0, 40),
                    shoes: String(item.outfit.shoes || '').slice(0, 40),
                    accessories: String(item.outfit.accessories || '').slice(0, 40),
                } : { top: String(item.outfit || '').slice(0, 40) },
                style: String(item.style || '').slice(0, 40),
                boundaries: (Array.isArray(item.boundaries) ? item.boundaries : []).slice(0, 4).map(x => String(x).slice(0, 30)),
                custom: previous.find(old => old.name === item.name)?.custom || [],
            })).filter(item => item.name));
            render();
            toast('更新好了');
        } catch (error) {
            toast(error?.message || '这次没感受到', 3000);
        } finally {
            busy = false;
        }
    }

    render();
    return { refresh: render };
}