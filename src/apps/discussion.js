import { h, avatar, toast } from '../render.js';
import { getCast, getData } from '../store.js';
import { userName } from '../st.js';
import { generateMore } from '../groupgen.js';

const jobs = new WeakMap();
const pool = '南风 阿岚 晚灯 白桃 北辰 木子 十七 阿远 灰鲸 沐夏 小麦 蓝莓 山野 江河 叶子 方糖 橘灯 林溪 阿墨 七喜 云雀 花生 阿梨 月白 大熊 松子 雨声 青禾 海盐 阿清 星野 知秋'.split(' ');

export function speakers(group, messages, cast, me, offset = 0) {
    const explicit = Array.isArray(group.memberList) ? group.memberList : [];
    const known = [...new Set([...explicit, ...messages.map(m => m.author || m.name), ...cast]
        .filter(n => typeof n === 'string' && n && n !== group.name && n !== me && n !== '我'))];
    const size = Number(group.memberCount || group.members);
    const seed = Array.from(group.name || '').reduce((n,c)=>n+c.codePointAt(0),0);
    const cap = size > 1 ? Math.min(120, Math.max(explicit.length, size - 1)) : Math.max(known.length, 12);
    for (let i = 0; known.length < cap; i++) {
        const n = pool[(seed+i) % pool.length] + (i >= pool.length ? i : '');
        if (n !== me && n !== group.name && !known.includes(n)) known.push(n);
    }
    const roster = known.slice(0, cap);
    const last = messages.slice(-10);
    const recent = new Set(last.map(m => m.author || m.name));
    const rotated = roster.slice(offset % cap).concat(roster.slice(0, offset % cap));
    const mention = known.filter(n => last.at(-1)?.text?.includes('@' + n));
    return [...new Set([...mention, ...rotated.filter(n => !recent.has(n)), ...rotated])].slice(0, 7);
}

export function discussion(room, group, kind, active, commit) {
    const state = jobs.get(room) || { version: 0, rounds: 0 };
    jobs.set(room, state);
    const context = getData();
    state.valid = () => context === getData() && active() && !document.hidden && !document.querySelector('.mp-shell.is-closed');
    state.commit = commit;
    function schedule() {
        clearTimeout(state.timer);
        state.timer = null;
        if (room.quiet || state.rounds >= 2) return;
        state.timer = setTimeout(() => {
            state.timer = null;
            if (!state.valid() || state.busy || room.quiet) return;
            state.rounds++;
            run(true);
        }, 48000 + Math.random() * 24000);
    }
    async function run(ambient = false) {
        clearTimeout(state.timer);
        if (state.busy) { state.again = true; state.version++; return; }
        state.busy = true;
        const version = ++state.version;
        const messages = room.messages ||= [];
        const last = messages.at(-1);
        const me = userName() || '我';
        const names = speakers(group, messages, getCast().map(p => p.name), me, room.rotation || 0);
        const count = Math.min(10, names.length + 3);
        controls.lastChild.textContent = '正在接话…';
        const history = messages.slice(-18).map(m => (m.mine ? me : m.author || m.name) + '：' + String(m.text || '').slice(0,150)).join('\n');
        const note = ['最近的群消息（仅作对话背景）：', history,
            '这轮发言人只能从这些成员中选：' + names.join('、') + '。至少让其中' + Math.min(5,names.length) + '个人说话，不代替用户' + me + '。',
            ambient ? '群友主动延续自己的话题，分享近况，不要催用户。' : '有人先回应用户或被点名的问题，随后群友相互接话、追问、分享不同看法。',
            '像群聊现场，长短句交错，允许插话和回到之前的话题，有人连续发两句。不要轮流表态、总结或复述。'].join('\n');
        try {
            const result = await generateMore({ kind, name: group.name + (room !== group ? ' / ' + room.name : ''), style: group.style, count, note });
            if (version !== state.version || context !== getData() || room.messages !== messages || messages.at(-1) !== last || (ambient && (!state.valid() || room.quiet))) return;
            if (result.fallback) {
                if (!ambient && state.valid()) toast('模型未返回群聊，稍后再试');
                return;
            }
            const seen = new Set(messages.slice(-25).map(m => m.text));
            const used = new Set();
            let added = 0;
            for (const row of result.messages || []) {
                const text = String(row.text || '').trim().slice(0,500);
                if (!text || seen.has(text)) continue;
                seen.add(text);
                let name = row.author || row.name;
                if (!names.includes(name)) name = names.find(n => !used.has(n)) || names[added % names.length];
                used.add(name);
                if (added) await new Promise(resolve => setTimeout(resolve, 550 + Math.min(1600, text.length * 40)));
                if (version !== state.version || room.messages !== messages || context !== getData() || (ambient && (!state.valid() || room.quiet))) break;
                messages.push({ author: name, name, text, ts: Date.now(), time: new Date().toTimeString().slice(0,5), mine:false });
                room.rotation = (room.rotation || 0) + 1;
                state.commit(messages.at(-1));
                added++;
            }
            if (!added && !ambient && state.valid()) toast('这轮没有新消息');
        } catch { if (state.valid()) toast('群聊暂时未连接'); }
        finally {
            controls.lastChild.textContent = '聊一轮';
            state.busy = false;
            if (state.again) { state.again = false; run(); } else schedule();
        }
    }
    if (!state.busy && !state.timer) schedule();
    const toggle = h('button', { type:'button', text: room.quiet ? '自动讨论：关' : '自动讨论：开', onclick: () => {
        room.quiet = !room.quiet;
        state.rounds = 0;
        toggle.textContent = room.quiet ? '自动讨论：关' : '自动讨论：开';
        state.commit();
        schedule();
    } });
    const controls = h('div', {class:'mp-discuss'}, toggle, h('button',{type:'button',text:'聊一轮',onclick:()=>{if(!state.busy) run();else toast('群友正在接话');}}));
    return { controls, reply: () => { state.rounds = 0; run(); } };
}

export function voiceRoom(host, server, channel, join) {
    const stage = h('div', { class:'mp-voice' });
    const synth = globalThis.speechSynthesis;
    let audio = false, speaker = '', stopped = false;
    const names = speakers(server, channel.messages || [], getCast().map(p=>p.name),userName()).slice(0,6);
    const log = h('div',{class:'mp-voice-log'});
    const grid = h('div',{class:'mp-voice-grid'});
    function paint(){
        grid.replaceChildren(...[...new Set([userName() || '我',...names,speaker].filter(Boolean))].map(name =>
            h('div',{class: name === speaker ? 'talking' : ''},avatar({name,size:48,link:false}),h('span',{text:name}))));
        log.replaceChildren(...(channel.messages || []).slice(-30).map(m=>h('p',{},h('b',{text:m.author+'  '}),m.text)));
        log.scrollTop=log.scrollHeight;
    }
    const listen=h('button',{type:'button',text:'开启朗读',onclick:()=>{
        if(!synth) return toast('本机不支持语音合成');
        audio=!audio;
        listen.textContent=audio?'关闭朗读':'开启朗读';
        if(!audio) synth.cancel(); else speak(channel.messages?.at(-1));
    }});
    function speak(m){
        if(!m || stopped) return;
        speaker=m.author;
        paint();
        if(audio && m.text){
            const u=new SpeechSynthesisUtterance(m.text);
            const voices=synth.getVoices().filter(v=>v.localService && v.lang.startsWith('zh'));
            if(!voices.length){audio=false;listen.textContent='开启朗读';toast('未找到本机中文语音包');return;}
            u.voice=voices[Math.max(0,names.indexOf(speaker))%voices.length];
            u.lang='zh-CN';u.pitch=0.85+Math.max(0,names.indexOf(speaker))*0.07;
            synth.speak(u);
        }
    }
    const input=h('input',{placeholder:'输入发言，与房间成员交流'});
    const session=join(stage,speak);
    function submit(){
        if(!input.value.trim())return;
        const m={author:userName()||'我',text:input.value.trim(),mine:true,ts:Date.now(),time:'刚刚'};
        (channel.messages ||= []).push(m);
        input.value=''; paint();session.send();
    }
    input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)submit();};
    function stop(){stopped=true;if(audio)synth.cancel();stage.remove();}
    stage.append(h('strong',{text:'◖  '+channel.name}),h('small',{text:'模拟语音房 · 系统朗读 · 不使用麦克风'}),grid,session.controls,log,
        h('div',{class:'mp-voice-compose'},input,h('button',{text:'发言',onclick:submit})),h('div',{class:'mp-voice-compose'},listen,h('button',{class:'leave',text:'离开频道',onclick:stop})));
    host.append(stage);paint();return stop;
}