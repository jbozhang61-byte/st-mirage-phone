import { key, knownPeople, rankPeople } from './people-search.js';
import { allCharacters } from '../st.js';
import { getCast } from '../store.js';
/**
 * 相遇：写一个你想要的人，见几个候选人，然后开始约会。
 */
import { h, icon, avatar, sheet, confirmSheet, toast } from '../render.js';
import { getData, saveNow, upsertPerson, ensureThread, findPerson, appendMessages, getSelfProfile } from '../store.js';
import { findMatches } from '../ai.js';
import { MAX_DATES, STAGES, VIBES } from '../spark.js';
import { setOneShot, sendAsUserAndGenerate, subscribe, userName } from '../st.js';
import { difficultyOf, canTake, dualPower, relationOf } from '../difficulty.js';
import { powerOf, charmOf } from '../power.js';

const TONE_STYLE = {
    warm: 'linear-gradient(150deg, #f6b38a, #b5654f)',
    danger: 'linear-gradient(150deg, #6f5bd8, #2a1d4d)',
    young: 'linear-gradient(150deg, #8fd6c4, #3f8f86)',
    mature: 'linear-gradient(150deg, #9fb0c9, #3f4a5f)',
    mystery: 'linear-gradient(150deg, #7c6a9e, #241f36)',
};

const AGE_FILTERS = [
    { id: 'all', label: '年龄不限', prompt: '' },
    { id: '18-25', label: '18-25', prompt: '年龄要求：18-25 岁' },
    { id: '26-30', label: '26-30', prompt: '年龄要求：26-30 岁' },
    { id: '31-38', label: '31-38', prompt: '年龄要求：31-38 岁' },
    { id: '39+', label: '39+', prompt: '年龄要求：39 岁以上' },
];

export function mountSpark(host, { nav, params = {} }) {
    let tab = 'discover';
    let busy = false;
    let index = 0;
    const prefs = () => {
        const data=getData();
        data.appsData ||= {};
        return data.appsData.encounter ||= {mode:'auto',required:'',excluded:'',saved:[]};
    };
    let vibes = prefs().vibes || [];
    let savedOnly=false, status='', request=0;
    const catalog=knownPeople(getCast(),allCharacters());
    const action=(text,onclick,on=false)=>h('button',{type:'button',class:'mp-find-choice'+(on?' on':''),text,onclick});
    function cancel(){
        request++;
        busy=false;
        status='已停止等待，保留上次结果';
        render();
    }
    let ageFilter = getData().spark?.ageFilter || 'all';

    const el = h('div', { class: 'mp-sp' });
    const body = h('div', { class: 'mp-sp__body' });
    const head = h('div', { class: 'mp-sp__head' },
        h('div', { class: 'mp-sp__brand' },
            h('div', { class: 'mp-sp__title', text: '相遇' }),
            h('div', { class: 'mp-sp__sub', text: '写一个你想遇见的人' }),
        ),
        h('div', { class: 'mp-sp__tabs' },
            tabButton('discover', '发现'), tabButton('dates', '约会'),
        ),
    );
    el.append(head, body);
    host.appendChild(el);

    function tabButton(id, label) {
        return h('button', { type: 'button', class: 'mp-sp__tab' + (tab === id ? ' on' : ''), text: label, onclick: () => { tab = id; render(); } });
    }

    function render() {
        [...head.querySelectorAll('.mp-sp__tab')].forEach(button => {
            button.classList.toggle('on', button.textContent === (tab === 'discover' ? '发现' : '约会'));
        });
        const keep = body.scrollTop;
        body.innerHTML = '';
        if (tab === 'discover') renderDiscover();
        else renderDates();
        body.scrollTop = keep;
    }

    /* ------------------------------ 发现 ------------------------------ */

    function renderDiscover() {
        const data = getData();
        const settings=prefs();
        const candidates=savedOnly?settings.saved:(data.spark?.candidates || []);
        const suggestions=h('div',{class:'mp-find-hits'});
        const suggest=value=>{
            suggestions.replaceChildren();
            if(!value.trim()||settings.mode==='new'||busy)return;
            const people=catalog;
            for(const p of rankPeople(people,{description:value,local:true,age:ageFilter,required:settings.required,excluded:settings.excluded}).slice(0,5)){
                suggestions.append(action(p.name+' · '+p.source,()=>search({description:p.name,local:true})));
            }
        };
        const criteria=(field,placeholder)=>h('input',{class:'mp-find-input',placeholder,value:settings[field],maxlength:100,disabled:busy,
            oninput:e=>{settings[field]=e.target.value;suggest(data.spark.description||'');},
            onkeydown:e=>{if(e.key==='Enter'&&!e.isComposing)search();}});
        // 偏好
        body.appendChild(h('div', { class: 'mp-sp__prompt-card' },
            h('div',{class:'mp-find-bar'},...[['auto','智能寻找'],['local','已有角色'],['new','新人物']].map(([id,label])=>action(label,()=>{
                if(!busy){settings.mode=id;render();}
            },settings.mode===id))),
            h('div',{class:'mp-sp__prompt-label',text:settings.mode==='local'?'只查当前世界和角色卡，不调用 AI':'输入姓名、职业或一段描述'}),
            h('textarea', {
                class: 'mp-sp__input', rows: '3', id: 'mp_sp_desc', maxlength:300, disabled:busy,
                onkeydown:e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)&&!e.isComposing)search();},
                placeholder: '例如：住在这座城市里，话不多，但会在下雨天给你送伞的人',
                text: data.spark?.description || '',
                oninput: event => {
                    const d = getData();
                    d.spark = d.spark || { candidates: [], matches: [] };
                    d.spark.description = event.target.value;
                    suggest(event.target.value);
                },
            }),
            suggestions,
            h('div',{class:'mp-find-fields'},criteria('required','必须包含，如 医生'),criteria('excluded','排除，如 吸烟')),
            h('small',{class:'mp-find-note',text:'多个关键词用空格分隔，必含词须全部出现在资料里。'}),
            h('div', { class: 'mp-sp__vibes' }, VIBES.map(vibe => h('button', {
                type: 'button',
                class: 'mp-sp__vibe' + (vibes.includes(vibe.id) ? ' on' : ''),
                text: vibe.label,
                onclick: () => {
                    const area = document.querySelector('#mp_sp_desc');
                    const d = getData();
                    d.spark = d.spark || { candidates: [], matches: [] };
                    if (area) d.spark.description = area.value;
                    if (busy) return;
                    vibes = vibes.includes(vibe.id) ? vibes.filter(id => id !== vibe.id) : [...vibes, vibe.id];
                    settings.vibes=vibes;
                    render();
                },
            }))),
            h('div', { class: 'mp-sp__ages' }, AGE_FILTERS.map(option => h('button', {
                type: 'button',
                class: 'mp-sp__ageopt' + (ageFilter === option.id ? ' on' : ''),
                text: option.label,
                onclick: () => {
                    const area = document.querySelector('#mp_sp_desc');
                    const d = getData();
                    d.spark = d.spark || { candidates: [], matches: [] };
                    if (area) d.spark.description = area.value;
                    if (busy) return;
                    ageFilter = option.id;
                    d.spark.ageFilter = ageFilter;
                    saveNow('data');
                    render();
                },
            }))),
            h('button', {
                class: 'mp-sp__go', type: 'button', disabled: busy,
                onclick: () => { if (!busy) search(); },
            }, icon(busy ? 'refresh' : 'sparkle'), h('span', { text: busy ? '正在找…' : '开始匹配' })),
        ));

        body.append(h('div',{class:'mp-find-bar'},
            action('收藏夹 '+settings.saved.length,()=>{savedOnly=!savedOnly;index=0;render();},savedOnly),
            busy?action('停止等待',cancel):action('重置条件',()=>{
                Object.assign(settings,{required:'',excluded:'',mode:'auto',vibes:[]});
                ageFilter='all';vibes=[];savedOnly=false;
                Object.assign(data.spark,{ageFilter:'all',description:'',candidates:[]});
                status='';saveNow('data');render();
            }),
            action('清除历史',()=>{data.spark.history=[];saveNow('data');render();})));
        if(savedOnly&&settings.saved.length===0)body.append(action('返回搜索',()=>{savedOnly=false;render();}));
        const history = Array.isArray(data.spark?.history) ? data.spark.history : [];
        if (!savedOnly && history.length) {
            body.appendChild(h('div', { class: 'mp-sp__history' },
                h('div', { class: 'mp-sp__history-label', text: '最近搜索' }),
                h('div', { class: 'mp-sp__history-row' }, ...history.slice(0, 5).map(entry => h('button', {
                    type: 'button', class: 'mp-sp__history-chip',
                    text: [
                        entry.description?.length > 18 ? entry.description.slice(0, 18) + '…' : entry.description,
                        entry.age && entry.age !== 'all' ? entry.age + '岁' : '',
                        entry.required && '含 ' + entry.required,
                        entry.excluded && '排除 ' + entry.excluded,
                        ...(entry.vibes || []).map(id => VIBES.find(v => v.id === id)?.label),
                        ({ local: '已有角色', new: '新人物' })[entry.mode],
                    ].filter(Boolean).join(' · ') || '看看谁在这里',
                    onclick: () => {
                        if(busy)return;
                        Object.assign(settings,{mode:entry.mode||'auto',required:entry.required||'',excluded:entry.excluded||''});
                        vibes = [...(entry.vibes || [])];
                        ageFilter = entry.age || 'all';
                        const area = document.querySelector('#mp_sp_desc');
                        if (area) area.value = entry.description || '';
                        if (!busy) search({ description: entry.description || '', vibes: [...vibes], age: ageFilter });
                    },
                }))),
            ));
        }

        if(!busy && status && !savedOnly)body.append(h('div',{class:'mp-find-status',text:status}));
        if (!candidates.length) {
            body.appendChild(h('div', { class: 'mp-sp__empty' },
                h('div', { class: 'mp-sp__empty-icon' }, icon('heart')),
                h('div', { class: 'mp-sp__empty-title', text: savedOnly?'还没有收藏':busy?'正在寻找…':'还没有候选人' }),
                h('div', { class: 'mp-sp__empty-text', text: savedOnly?'点人物卡上的收藏按钮即可存入。':'可以试试减少必含词，或放宽年龄条件。' }),
            ));
            return;
        }

        if (index >= candidates.length) index = 0;
        const person = candidates[index];
        body.appendChild(h('div', { class: 'mp-sp__resultbar' },
            h('span', { text: (savedOnly?'已收藏 ':'为你找到 ') + candidates.length + ' 人' }),
            action('返回条件',()=>{body.scrollTop=0;}),
            h('button', { type: 'button', class: 'mp-sp__again', disabled: busy, text: savedOnly?'返回搜索':'换一批', onclick: () => { if(savedOnly){savedOnly=false;index=0;render();}else if(!busy)search({again:true}); } }),
        ));
        body.append(h('div',{class:'mp-find-bar mp-find-results'},...candidates.map((p,i)=>action(p.name,()=>{index=i;render();},i===index))));
        const saved=settings.saved.some(p=>key(p.name)===key(person.name));
        body.append(h('div',{class:'mp-find-info'},h('span',{text:[person.source,...(person.reasons||[])].filter(Boolean).join(' · ')||'候选资料'}),
            action(saved?'取消收藏':'☆ 收藏',()=>{
                settings.saved=saved?settings.saved.filter(p=>key(p.name)!==key(person.name)):[person,...settings.saved];
                saveNow('data');render();
            },saved)));
        body.appendChild(candidateCard(person, candidates.length));

        body.appendChild(h('div', { class: 'mp-sp__hint', text: '同时最多和 ' + MAX_DATES + ' 个人约会。心动之后，TA 会出现在「消息」里。' }));
    }

    function candidateCard(person, total) {
        return h('div', { class: 'mp-sp__card' },
            h('div', { class: 'mp-sp__portrait', style: { background: TONE_STYLE[person.tone] || TONE_STYLE.warm } },
                h('span', { class: 'mp-sp__blob a' }),
                h('span', { class: 'mp-sp__blob b' }),
                h('span', { class: 'mp-sp__initial', text: (person.name || '?').slice(0, 1) }),
                h('div', { class: 'mp-sp__namebar' },
                    h('div', { class: 'mp-sp__name' }, person.name, person.age ? h('span', { class: 'mp-sp__age', text: String(person.age).replace(/岁$/, '') + ' 岁' }) : null),
                    h('div', { class: 'mp-sp__job', text: person.job || '' }),
                ),
                h('span', { class: 'mp-sp__count', text: (index + 1) + ' / ' + total }),
            ),
            h('div', { class: 'mp-sp__info' },
                (() => {
                    const diff = difficultyOf(person);
                    return h('div', { class: 'mp-sp__diffrow' },
                        h('span', { class: 'mp-sp__diff is-' + diff.key, text: '攻略难度 · ' + diff.label + (diff.special ? ' · ' + diff.special : '') }),
                        h('div', { class: 'mp-sp__diffbar' }, h('i', { style: { width: diff.score + '%' } })),
                        h('span', { class: 'mp-sp__diffnum', text: diff.score }),
                    );
                })(),
                (() => {
                    const me = getSelfProfile();
                    const mine = powerOf({ name: userName() || '我', desc: me.personality || '', power: me.power }).score;
                    const dual = dualPower(person, mine);
                    const myCharm = charmOf({ name: userName() || '我', power: me.power });
                    const herCharm = charmOf({ name: person.name, desc: person.bio || person.job || '' });
                    const relation = relationOf({ myCharm, myDefense: dual.myDefense, herCharm, herDefense: dual.defense });
                    return h('div', { class: 'mp-power__dual' },
                        h('div', { class: 'mp-power__verdict' + (dual.ok ? ' is-ok' : ' is-short') },
                            h('span', { class: 'mp-power__mine', text: '我的攻略力 ' + dual.myAttack }),
                            h('b', { text: dual.ok ? '拿得下' : '还差 ' + dual.gap }),
                            h('span', { class: 'mp-power__need', text: '攻略 TA 需要 ' + dual.defense })),
                        h('div', { class: 'mp-power__second' },
                            h('span', { text: 'TA 的攻略力 ' + (dual.attack || '未知') }),
                            h('span', { text: '别人攻略我 需要 ' + dual.myDefense })),
                        h('div', { class: 'mp-power__second' },
                            h('span', { text: '我的魅力 ' + myCharm }),
                            h('span', { text: 'TA 的魅力 ' + herCharm })),
                        h('div', { class: 'mp-power__relation is-' + relation.key, text: relation.text }));
                })(),
                h('div', { class: 'mp-sp__tags' }, (person.tags || []).slice(0, 10).map(tag => h('span', { class: 'mp-sp__tag', text: tag }))),
                h('div', { class: 'mp-sp__bio', text: person.bio }),
                person.appearance ? h('div', { class: 'mp-sp__bio', text: '外貌：' + person.appearance }) : null,
                person.background ? h('div', { class: 'mp-sp__bio', text: '来历：' + person.background }) : null,
                person.boundaries ? h('div', { class: 'mp-sp__bio', text: '雷点：' + person.boundaries }) : null,
                person.opening ? h('div', { class: 'mp-sp__opening' },
                    h('span', { class: 'mp-sp__opening-label', text: 'TA 可能会先说' }),
                    h('span', { text: '「' + person.opening + '」' }),
                ) : null,
                h('div', { class: 'mp-sp__actions' },
                    h('button', { type: 'button', class: 'mp-sp__skip', onclick: () => { index += 1; render(); } }, icon('close'), '跳过'),
                    h('button', { type: 'button', class: 'mp-sp__like', onclick: () => like(person) }, icon('heart'), '心动'),
                ),
            ),
        );
    }

    async function search(options = {}) {
        if (busy) return;
        const token=++request;
        busy = true;savedOnly=false;
        const area = body.querySelector('#mp_sp_desc');
        const description = String(options.description ?? area?.value ?? '').trim();
        const useVibes = options.vibes || vibes;
        const useAge = options.age || ageFilter;
        const data = getData();
        data.spark = data.spark || { candidates: [], matches: [] };
        data.spark.description = description;
        data.spark.ageFilter = useAge;
        saveNow('data');
        render();
        try {
            const cfg=prefs();
            cfg.vibes=[...useVibes];
            const {mode,required,excluded}=cfg;
            const args={description,age:useAge,required,excluded,vibes:useVibes,omit:options.again?(data.spark.candidates||[]).map(p=>p.name):[]};
            const locals=mode==='new'?[]:rankPeople(catalog,{...args,local:true});
            const exact=catalog.some(p=>key(p.name)===key(description));
            let candidates=exact&&mode!=='new'?locals.filter(p=>key(p.name)===key(description)):locals;
            const onlyLocal=options.local||mode==='local'||(mode==='auto'&&description&&(exact||locals.some(p=>p.named)));
            let backup=false;
            if(!onlyLocal){
                const agePrompt=AGE_FILTERS.find(option=>option.id===useAge)?.prompt;
                const query=[description,agePrompt,required&&'资料必须逐字包含：'+required,excluded&&'排除：'+excluded,
                    mode==='new'&&'只创造新人物，不复用已有角色',args.omit.length&&'不重复这些人：'+args.omit.join('、')].filter(Boolean).join('；');
                const generated=await findMatches({description:query,vibes:useVibes});
                if(token!==request||getData()!==data)return;
                backup=generated.some(p=>p.source==='备用资料');
                const omit=mode==='new'?[...args.omit,...getCast().map(p=>p.name),...allCharacters().map(p=>p.name)]:args.omit;
                candidates=rankPeople([...locals,...generated],{...args,omit});
            }
            if(token!==request||getData()!==data)return;
            const latest=data;
            candidates=candidates.slice(0,6);
            status=(backup?'AI 未返回可用结果，已查本地资料。':'')+(candidates.length?'按匹配条件排序':options.again?'没有更多符合条件的人，保留上批结果':'没有符合条件的人。指定年龄时会排除年龄不详的人。');
            if(!options.again||candidates.length)latest.spark.candidates=candidates;
            index = 0;
            if (description || useAge !== 'all'||required||excluded||useVibes.length) {
                const history = (latest.spark.history || []).filter(entry => entry.description !== description || entry.age !== useAge||entry.mode!==mode||entry.required!==required||entry.excluded!==excluded||String(entry.vibes)!==String(useVibes));
                history.unshift({ description, mode, required, excluded, vibes: [...useVibes], age: useAge, at: Date.now() });
                latest.spark.history = history.slice(0, 6);
            }
            saveNow('data');
            toast(candidates.length ? '找到了 ' + candidates.length + ' 个人' : '暂时没找到合适的人，换个说法试试', 3000);
        } catch (error) {
            if(token===request)toast('没匹配上，再试一次', 3000);
        } finally {
            if(token===request){
                busy = false;
                render();
                if(tab==='discover')body.querySelector('.mp-find-status')?.scrollIntoView({block:'start'});
            }
        }
    }

    function like(person) {
        const data = getData();
        const matches = data.spark?.matches || [];
        if (matches.some(match => match.name === person.name)) {
            toast('你们已经匹配过了');
            return;
        }
        if (matches.length >= MAX_DATES) {
            toast('同时最多和 ' + MAX_DATES + ' 个人约会，先去结束一个', 3200);
            return;
        }
        if(!findPerson(person.name))upsertPerson({
            name: person.name,
            role: person.job || '',
            relation: '在「相遇」认识',
            desc: [person.age&&('年龄：'+person.age+'岁'),person.bio,person.appearance,person.background,person.boundaries].filter(Boolean).join(' · '),
            style: '说话方式：' + (person.tags || []).join('、'),
        });
        const thread = ensureThread([person.name], { note: '在「相遇」认识。' + (person.tags || []).join('、') });
        if (thread && person.opening) {
            appendMessages(thread.id, [{ from: 'them', sender: person.name, type: 'text', text: person.opening }], { unread: true });
        }
        data.spark.matches = [...matches, {
            id: 'm' + Date.now().toString(36),
            name: person.name,
            stage: STAGES[0],
            difficulty: difficultyOf(person).score,
            dates: [],
            ts: Date.now(),
        }];
        saveNow('data');
        toast('匹配成功，去「消息」里聊聊吧');
        tab = 'dates';
        render();
    }

    /* ------------------------------ 约会 ------------------------------ */

    function renderDates() {
        const matches = getData().spark?.matches || [];
        if (!matches.length) {
            body.appendChild(h('div', { class: 'mp-sp__empty' },
                h('div', { class: 'mp-sp__empty-icon' }, icon('heart')),
                h('div', { class: 'mp-sp__empty-title', text: '还没有在约会的人' }),
                h('div', { class: 'mp-sp__empty-text', text: '去「发现」里找一个想见的人。' }),
                h('button', { class: 'mp-btn primary', type: 'button', text: '去发现', onclick: () => { tab = 'discover'; render(); } }),
            ));
            return;
        }

        body.appendChild(h('div', { class: 'mp-sp__limit', text: '进行中 ' + matches.length + ' / ' + MAX_DATES + '（同时最多 ' + MAX_DATES + ' 个）' }));
        for (const match of matches) {
            const last = match.dates?.[match.dates.length - 1];
            body.appendChild(h('div', { class: 'mp-sp__match' },
                avatar({ name: match.name, size: 46, cls: 'mp-sp__match-avatar' }),
                h('div', { class: 'mp-sp__match-main' },
                    h('div', { class: 'mp-sp__match-top' },
                        h('span', { class: 'mp-sp__match-name', text: match.name }),
                        h('span', { class: 'mp-sp__stage', text: match.stage }),
                        Number.isFinite(Number(match.difficulty))
                            ? h('span', { class: 'mp-sp__matchdiff is-' + difficultyOf(match).key, text: difficultyOf(match).label })
                            : null,
                    ),
                    h('div', { class: 'mp-sp__match-sub', text: last ? '上次：' + last.title : '还没见过面' }),
                ),
                h('div', { class: 'mp-sp__match-actions' },
                    h('button', { type: 'button', class: 'mp-sp__mini', onclick: () => openChat(match) }, icon('message'), '聊天'),
                    h('button', { type: 'button', class: 'mp-sp__mini accent', onclick: () => date(match) }, icon('sparkle'), '约会'),
                    h('button', { type: 'button', class: 'mp-sp__mini ghost', onclick: () => endMatch(match) }, icon('close')),
                ),
            ));
        }
    }

    function openChat(match) {
        const thread = findThreadByMember(match.name);
        if (thread) nav.go('chat', { threadId: thread.id });
        else {
            const created = ensureThread([match.name], { note: '在「相遇」认识' });
            if (created) nav.go('chat', { threadId: created.id });
        }
    }

    function findThreadByMember(name) {
        return getData().threads.find(thread => thread.members.includes(name)) || null;
    }

    async function date(match) {
        const data = getData();
        const place = data.meta?.city || '旧城';
        const person = findPerson(match.name) || {};
        const input = h('textarea', {
            class: 'mp-input', rows: '4',
            placeholder: '你这次想对' + match.name + '说什么、做什么？',
            text: '我约了' + match.name + '，今天在' + place + '见面。',
        });
        const s = sheet({
            title: '和' + match.name + '的约会',
            content: h('div', { class: 'mp-field-list' },
                h('div', { class: 'mp-sp__hint', text: '这句话会以你的身份发进酒馆聊天，然后由 AI 接着写。' }),
                input,
            ),
            actions: h('button', {
                class: 'mp-btn primary small', type: 'button', text: '发出去，开始约会',
                onclick: () => {
                    const own = input.value.trim();
                    if (!own) { toast('先写一句你自己的话'); return; }
                    const target = (data.spark.matches || []).find(item => item.id === match.id);
                    if (target) {
                        target.dates = [...(target.dates || []), { id: 'd' + Date.now().toString(36), title: '和' + match.name + '的一次约会', text: own, ts: Date.now() }];
                        const step = Math.min(STAGES.length - 1, Math.floor(target.dates.length / 2) + (target.dates.length >= 1 ? 1 : 0));
                        target.stage = STAGES[Math.min(step, STAGES.length - 1)];
                        saveNow('data');
                    }
                    const profile = [
                        '【这次约会的对象】',
                        match.name + (person.role ? '，' + person.role : '') + '。',
                        person.desc || '',
                        person.relation ? '和我的关系：' + person.relation + '。' : '',
                        person.style ? '说话方式：' + person.style + '。' : '',
                        '写这次约会时，请让这个人的性格、身份和说话方式体现出来，不要只出现一个名字。',
                    ].filter(Boolean).join('\n');
                    setOneShot(profile);
                    let off = null;
                    try {
                        off = subscribe('GENERATION_ENDED', () => { setOneShot(''); off?.(); });
                    } catch { /* ignore */ }
                    s.close();
                    nav.close?.();
                    const ok = sendAsUserAndGenerate(own);
                    toast(ok ? '已发出你的话，正在生成…' : '没能发到酒馆聊天，检查是否打开了聊天', 3200);
                },
            }),
        });
    }

    async function endMatch(match) {
        if (!(await confirmSheet('结束和「' + match.name + '」的约会？聊天记录会留着。', { ok: '结束', danger: true }))) return;
        const data = getData();
        data.spark.matches = (data.spark.matches || []).filter(item => item.id !== match.id);
        saveNow('data');
        render();
    }

    render();
    if(params.person)search({description:params.person,local:true});
    return { refresh: render, destroy:()=>{request++;} };
}