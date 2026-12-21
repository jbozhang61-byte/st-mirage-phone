export const key = value => String(value ?? '').normalize('NFKC').toLowerCase().replace(/[\s·・，,、。!！?？「」“”]/g,'');
export const words = value => [...new Set(String(value || '').split(/[\s、，,；;]+/).map(key).filter(Boolean))];
export function searchable(person) {
    return key([person.name,person.job,person.role,person.intent,person.need,person.demand,person.build,person.when,
        person.tags,person.bio,person.appearance,person.background,person.desc,person.summary,person.relation,person.style,person.stage,person.custom].join(' '));
}
export function knownPeople(cast,cards) {
    const rows=[];
    for(const [people,source] of [[cast,'当前世界'],[cards,'角色卡']]){
        for(const p of people){
            if(!p?.name)continue;
            const bio = [p.desc,p.description,p.scenario,p.personality].filter(Boolean).join(' · ');
            const age = String(p.age || bio.match(/年龄[：:\s]*(\d{1,3})(?!\d)/)?.[1] || bio.match(/(?:^|[^\d])(\d{1,3})\s*岁/)?.[1] || '');
            rows.push({name:p.name,job:p.role||'',age,source,known:true,tone:'mystery',bio:bio.slice(0,400),
                tags:Array.isArray(p.tags)?p.tags.slice(0,10):[],opening:'',id:'local-'+source+'-'+rows.length});
        }
    }
    return rows;
}

export function rankPeople(list, {description='',age='all',required='',excluded='',vibes=[],local=false,omit=[]}={}) {
    const query=key(description);
    const range=description.normalize('NFKC').match(/(\d{2})\s*(?:岁?\s*[-~至到]\s*(\d{2}))?\s*岁(以上|以下)?/);
    const terms=words(range?description.replace(range[0],''):description);
    const low=range&&range[3]!=='以下'?Number(range[1]):18;
    const high=range&&range[3]!=='以上'?Number(range[2]||range[1]):Infinity;
    const must=words(required), avoid=words(excluded);
    const [min,max]=age.replace('+','').split('-').map(Number);
    const hidden=new Set(omit.map(key));
    const ranked=[];
    for(const p of list){
        const name=key(p.name);
        if(!name || hidden.has(name))continue;
        const years=Number(String(p.age||'').match(/\d+/)?.[0]);
        if((range && !(years>=low&&years<=high)) || years<18 || (age!=='all' && !(years>=min && years<=(max||Infinity))))continue;
        const text=searchable(p);
        if(must.some(word=>!text.includes(word))||avoid.some(word=>text.includes(word)))continue;
        const named=query && (query===name || (name.length>=2 && query.includes(name)) || (query.length>=2 && name.includes(query)));
        const hits=terms.filter(w=>text.includes(w));
        if((local||p.source==='备用资料') && terms.length && !named && !hits.length)continue;
        const reasons=[named?'姓名匹配':'',...hits.filter(t=>t!==name),...must,vibes.includes(p.tone)?'气质相符':'',age!=='all'||range?'年龄符合':''].filter(Boolean);
        const score=(query===name?1000:named?500:0)+hits.length*20+(vibes.includes(p.tone)?10:0)+(p.known?2:0);
        ranked.push({...p,score,named:!!named,reasons:[...new Set(reasons)]});
    }
    const seen=new Set();
    return ranked.sort((a,b)=>b.score-a.score).filter(p=>{
        const id=key(p.name);
        if(seen.has(id))return false;
        seen.add(id);return true;
    });
}