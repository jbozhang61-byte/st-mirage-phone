import { h, icon, avatar, sheet, toast } from '../render.js';
import { getData, getCast, saveNow } from '../store.js';
import { replyInChat } from '../ai.js';
import { userName } from '../st.js';
import { openComments } from './comments.js';

function state() {
    const data = getData();
    data.socialStories ||= {};
    return data.socialStories.studio ||= { threads: [], reels: [] };
}
const btn=(text,onclick)=>h('button',{type:'button',text,onclick});
const save=()=>saveNow('data');
function layer(host,label){
    const page=h('div',{class:'mp-studio'});
    const bar=h('div',{class:'mp-studio-bar'},btn('‹',()=>page.remove()),h('strong',{text:label}));
    const content=h('div',{class:'mp-studio-body'});
    page.append(bar,content);host.append(page);
    return {page,bar,content};
}
const waiting = new WeakSet();
export function inbox(host,posts,target,share){
    const context=getData();
    const {threads}=state();
    const {page,bar,content}=layer(host,share?'分享给': '消息');
    const find=h('input',{type:'search',placeholder:'搜索或输入用户名',class:'mp-inbox-find'});
    const results=h('div',{});
    const me=userName()||'我';
    const names=[...new Set([...getCast().map(p=>p.name),...posts.map(p=>p.author)])].filter(n=>n&&n!==me);
    function directory(){
        results.replaceChildren();
        const q=find.value.trim().toLowerCase();
        const rows=[...threads].sort((a,b)=>b.at-a.at);
        const options=[...new Set([...rows.map(t=>t.name), ...names,find.value.trim()])];
        for(const name of options.filter(n=>n&&n!==me&&n.toLowerCase().includes(q))){
            const t=threads.find(t=>t.name===name);
            const row=btn('',()=>conversation(name));
            row.className='mp-direct-row';
            row.append(avatar({name,size:50,link:false}),h('div',{},h('b',{text:name}),h('small',{text:t?.draft?'草稿 · '+t.draft:t?.messages.at(-1)?.text||'发送消息'})),t?.unread?h('i',{}):'');
            results.append(row);
        }
        if(!results.childElementCount)results.append(h('p',{class:'mp-list-empty',text:'输入角色名，开始私聊'}));
    }
    find.oninput=directory;
    content.append(find,results);directory();
    function conversation(name){
        let t=threads.find(t=>t.name===name);
        if(!t){t={name,messages:[],at:Date.now()};threads.unshift(t);}
        t.unread=false;save();
        const view=layer(host,name);
        view.bar.firstChild.onclick=()=>{view.page.remove();directory();};
        const input=h('input',{placeholder:'发消息…',value:t.draft||''});
        input.oninput=()=>{t.draft=input.value;};
        const draw=()=>{
            view.content.replaceChildren();
            view.content.append(h('div',{class:'mp-direct-bio'},avatar({name,size:68,link:false}),h('strong',{text:name}),h('small',{text:'Instagram · 私信'})));
            if(!t.messages.length)view.content.append(h('p',{class:'mp-list-empty',text:'与 '+name+' 的对话仅显示在 Instagram 中'}));
            for(const m of t.messages){
                const bubble=btn(m.text+(m.heart?'  ♥':''),()=>{m.heart=!m.heart;save();draw();});
                bubble.className='mp-direct-msg'+(m.mine?' mine':'');
                if(m.postId) {
                    const shared=posts.find(p=>p.id===m.postId);
                    const clip=state().reels.find(p=>p.id===m.postId);
                    const preview=h('div',{class:'mp-direct-photo',text:clip?'▶ 查看 Reel':shared?'查看帖子':'原动态已更新',onclick:event=>{
                        event.stopPropagation();
                        if(shared)openComments(shared,'Instagram');
                        if(clip){
                            const player=h('video',{controls:true,playsinline:true,style:{width:'100%',maxHeight:'55vh'}});
                            const box=sheet({title:clip.author,content:player});
                            videoStore(clip.id).then(file=>{
                                if(!file||!player.isConnected)return;
                                player.src=URL.createObjectURL(file);
                                box.done.then(()=>{player.pause();URL.revokeObjectURL(player.src);});
                            });
                        }
                    }});
                    if(shared && share?.id===shared.id)preview.style.backgroundImage=share.cover;
                    bubble.prepend(preview);
                }
                view.content.append(bubble);
            }
            if(waiting.has(t))view.content.append(h('small',{text:'正在输入…'}));
            view.content.scrollTop=view.content.scrollHeight;
        };
        async function send(attached){
            const text=attached?'分享了 '+attached.author+' 的帖子：'+attached.text:input.value.trim();
            if(!text||waiting.has(t))return;
            t.messages.push({text,mine:true,ts:Date.now(),postId:attached?.id});
            input.value='';t.draft='';t.at=Date.now();save();
            waiting.add(t);draw();
            try{
                const reply=await replyInChat({app:'Instagram',chat:{name},messages:t.messages});
                if(context!==getData())return;
                if(reply)t.messages.push({name,text:reply,ts:Date.now()});
                t.unread=!view.page.isConnected;t.at=Date.now();
            }catch{toast('回复暂时不可用');}
            finally{waiting.delete(t);if(context===getData()){save();draw();directory();}}
        }
        input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)send();};
        view.page.append(h('div',{class:'mp-direct-compose'},input,btn('发送',()=>send())));
        if(share)view.page.append(btn('确认分享帖子',e=>{e.target.remove();send(share);}));
        draw();
    }
    if(target)conversation(target);
}

function videoStore(key, file){
    return new Promise((resolve,reject)=>{
        const open=indexedDB.open('mirage-reels',1);
        open.onupgradeneeded=()=>open.result.createObjectStore('clips');
        open.onerror=()=>reject(open.error);
        open.onsuccess=()=>{
            const db=open.result;
            const tx=db.transaction('clips',file?'readwrite':'readonly');
            const store=tx.objectStore('clips');
            const req=file?store.put(file,key):store.get(key);
            tx.oncomplete=()=>{db.close();resolve(req.result);};
            tx.onabort=()=>{db.close();reject(tx.error);};
        };
    });
}
export function reels(host,posts,cover,persist){
    const context=getData();
    const {page,bar,content}=layer(host,'Reels');
    page.classList.add('mp-reels');
    const clips=state().reels;
    const observer=new IntersectionObserver(entries=>{
        for(const entry of entries){
            const video=entry.target;
            if(entry.intersectionRatio>.65)video.play().catch(()=>{});else video.pause();
        }
    },{root:content,threshold:.65});
    const urls=[];
    function stop(){
        observer.disconnect();
        content.querySelectorAll('video').forEach(v=>v.pause());
        urls.splice(0).forEach(url=>URL.revokeObjectURL(url));
    }
    bar.firstChild.onclick=()=>{stop();page.remove();};
    let savedOnly=false;
    function draw(){
        stop();content.replaceChildren();
        for(const item of [...clips,...posts.slice(0,12)]){
            if(savedOnly&&!item.favorited)continue;
            const panel=h('section',{class:'mp-reel'});
            if(item.clip){
                const video=h('video',{playsinline:true,loop:true,controls:true});
                video.muted=true;panel.append(video);
                videoStore(item.id).then(file=>{
                    if(!video.isConnected)return;
                    if(!file)throw Error();
                    video.src=URL.createObjectURL(file);urls.push(video.src);observer.observe(video);
                }).catch(()=>video.replaceWith(h('p',{text:'本机未找到视频'})));
            }else{
                panel.style.backgroundImage=cover(item);
                panel.append(h('small',{text:'照片动态'}));
            }
            const like=btn('',()=>{item.liked=!item.liked;paint();persist();});
            const bookmark=btn('',()=>{item.favorited=!item.favorited;paint();persist();});
            function paint(){like.textContent=(item.liked?'♥ ':'♡ ')+((Number(item.likes)||0)+Number(!!item.liked));bookmark.textContent=item.favorited?'已收藏':'收藏';}
            paint();
            panel.append(h('div',{class:'mp-reel-copy'},h('b',{text:'@'+item.author}),h('p',{text:item.text})),
                h('aside',{},like,btn('评论',()=>openComments(item,'Instagram')),bookmark,btn('分享',()=>inbox(page,posts,null,{...item,cover:item.clip?'':cover(item)}))));
            content.append(panel);
        }
    }
    const filter=btn('收藏',()=>{savedOnly=!savedOnly;filter.textContent=savedOnly?'全部':'收藏';draw();
        if(!content.childElementCount)content.append(h('p',{class:'mp-list-empty',text:'暂时没有收藏'}));
    });
    bar.append(filter);
    const file=h('input',{type:'file',accept:'video/*',hidden:true});
    file.onchange=()=>{
        const chosen=file.files[0];if(!chosen)return;
        const preview=h('video',{controls:true,playsinline:true});
        preview.src=URL.createObjectURL(chosen);
        const caption=h('textarea',{class:'mp-input',placeholder:'添加说明…'});
        const box=sheet({title:'新 Reel',content:h('div',{class:'mp-ig-publish'},preview,caption),actions:btn('发布',async e=>{
            if(!preview.videoWidth)return toast('请先确认视频可以播放');
            const id=crypto.randomUUID();
            e.target.disabled=true;
            try{
                await videoStore(id,chosen);
                if(getData()!==context)return;
                clips.unshift({id,author:userName()||'我',clip:true,text:caption.value.trim()||'新 Reel'});
                save();box.close();savedOnly=false;filter.textContent='收藏';draw();content.scrollTop=0;
            }catch{toast('本机视频保存失败');e.target.disabled=false;}
        })});
        box.done.then(()=>{URL.revokeObjectURL(preview.src);file.value='';});
    };
    bar.append(file,btn('＋ 视频',()=>file.click()));
    draw();
    return stop;
}