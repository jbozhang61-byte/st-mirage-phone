import { h, sheet, toast } from '../render.js';
import { generateMore } from '../groupgen.js';
import { getData, getFeed } from '../store.js';
import { openComments } from './comments.js';

export function broadcasts(body, data, save, query, nav) {
    const context = getData();
    data.channels ||= ['城市速报','周末去哪儿','深夜音乐台'].map((name,i)=>({name,id:'broadcast-'+i,posts:[],joined:false}));
    const list=h('div',{class:'mp-broadcast'});
    const persist=()=>save(data);
    const button=(text,onclick)=>h('button',{type:'button',text,onclick});
    const search=h('input',{type:'search',placeholder:'搜索频道',class:'mp-inbox-find',value:query});
    function directory(){
        nav.id = null;
        list.replaceChildren(search,button('＋ 创建频道',()=>{
            const name=h('input',{class:'mp-input',placeholder:'频道名称'});
            const bio=h('textarea',{class:'mp-input',placeholder:'简介与发布方向'});
            const box=sheet({title:'创建频道',content:h('div',{},name,bio),actions:button('创建',()=>{
                const text=name.value.trim();
                if(!text||data.channels.some(c=>c.name===text))return toast('请输入不重复的频道名');
                const c={name:text,id:'broadcast-'+Date.now(),bio:bio.value.trim(),joined:true,own:true,posts:[]};
                data.channels.unshift(c);nav.id=c.id;persist();box.close();open(c);
            })});
        }));
        for(const joined of [true,false]){
            list.append(h('b',{text:joined?'我的频道':'发现公开频道'}));
            for(const c of data.channels.filter(c=>c.joined===joined)){
                const row=button('',()=>open(c));
                row.className='mp-bc-row';
                row.append(h('i',{text:c.name[0]}),h('div',{},h('strong',{text:c.name}),h('small',{text:c.posts[0]?.text||c.bio||'打开频道查看动态'})),h('span',{text:c.own?'管理':c.joined?'已加入':'查看'}));
                list.append(row);
            }
        }
        search.oninput=()=>list.querySelectorAll('.mp-bc-row').forEach(n=>n.hidden=!n.textContent.toLowerCase().includes(search.value.toLowerCase()));
        search.oninput();
    }
    function open(c){
        nav.id=c.id;
        let busy=false;
        const add=text=>c.posts.unshift({id:c.id+'-'+Date.now()+'-'+c.posts.length,text,author:c.name,time:new Date().toLocaleString(),likes:0});
        function draw(){
            list.replaceChildren(h('div',{class:'mp-bc-head'},button('‹ 频道',directory),h('strong',{text:c.name}),
                c.own?button('发布',()=>{
                    const text=h('textarea',{class:'mp-input',rows:5,placeholder:'写一条广播…'});
                    const box=sheet({title:'发布到 '+c.name,content:text,actions:button('发送',()=>{
                        if(!text.value.trim())return;
                        add(text.value.trim());persist();box.close();draw();
                    })});
                }):button(c.joined?'退出':'加入',()=>{c.joined=!c.joined;persist();draw();})),
                h('small',{text:c.bio||'公开频道 · 仅管理员可以广播'}));
            const generate=button('更新频道',async()=>{
                if(busy)return;busy=true;generate.textContent='更新中…';
                try{
                    const result=await generateMore({kind:'telegram',name:c.name,style:c.bio,count:3,note:'这是单向广播。生成三篇频道主发布的独立短讯，每篇带标题与细节，不生成对话。'});
                    if(context!==getData() || (getFeed('telegram')?.channels && getFeed('telegram').channels!==data.channels))return;
                    if(result.fallback)return toast('频道暂未取得新内容');
                    for(const row of result.messages||[])if(row.text&&!c.posts.some(p=>p.text===row.text))add(row.text);
                    persist();if(generate.isConnected)draw();
                } catch {toast('频道更新失败');} finally{busy=false;generate.textContent='更新频道';}
            });
            list.append(generate);
            if(!c.posts.length)list.append(h('p',{text:'还没有广播，点更新频道获取最新内容。'}));
            for(const p of [...c.posts].sort((a,b)=>Number(!!b.pin)-Number(!!a.pin))){
                const card=h('article',{},h('b',{text:(p.pin?'置顶 · ':'')+c.name}),h('p',{text:p.text}),h('small',{text:p.time}),
                    button(p.liked?'♥ 1':'♡ 喜欢',()=>{p.liked=!p.liked;persist();draw();}),button('评论',()=>openComments(p,'Telegram')));
                if(c.own)card.append(button(p.pin?'取消置顶':'置顶',()=>{p.pin=!p.pin;persist();draw();}));
                list.append(card);
            }
        }
        draw();
    }
    body.append(list);
    const current = data.channels.find(c=>c.id===nav.id);
    if(current)open(current);else directory();
}