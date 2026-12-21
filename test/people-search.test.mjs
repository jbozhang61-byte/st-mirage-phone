import test from 'node:test';
import assert from 'node:assert/strict';
import { knownPeople, rankPeople } from '../src/apps/people-search.js';
import { normalizeData } from '../src/state.js';
import { sparkFallback } from '../src/spark.js';

const people=knownPeople([{name:'林青',role:'医生',desc:'年龄：26岁，常去摄影展'}],[
    {name:'林青岚',description:'30岁 医生 吸烟'},
    {name:'林青',description:'医生'}, {name:'Kai',description:'音乐人'}]);
test('exact names rank first and duplicate names collapse',()=>{
    assert.deepEqual(rankPeople(people,{description:'林青',local:true}).map(p=>p.name),['林青','林青岚']);
    assert.equal(rankPeople(people,{description:'ＫＡＩ',local:true})[0].name,'Kai');
});
test('age bounds, unknown ages, required and excluded words',()=>{
    const args={age:'26-30',required:'医生',excluded:'吸烟'};
    assert.deepEqual(rankPeople(people,args).map(p=>p.name),['林青']);
    assert.equal(rankPeople(people,{age:'39+'}).length,0);
    assert.equal(rankPeople(people,{required:'摄影 医生'}).length,1);
    assert.equal(rankPeople(people,{description:'27至30岁'}).length,1);
    assert.equal(rankPeople(people,{description:'26岁'}).length,1);
    assert.equal(rankPeople(people,{description:'30岁以上'}).length,1);
    assert.equal(rankPeople(people,{...args,omit:['林青']}).length,0);
});
test('offline biographies never echo the request as evidence',()=>{
    const description='火星测绘师';
    const pool=sparkFallback({description}).candidates;
    assert.equal(rankPeople(pool,{description}).length,0);
});
test('history and bookmarks persist after reload',()=>{
    const data=normalizeData({spark:{history:[{required:'医生',excluded:'吸烟',mode:'local'}],candidates:people},
        appsData:{encounter:{saved:[people[0]]},relationships:{stars:['林青'],notes:[]}}});
    assert.equal(data.spark.history[0].excluded,'吸烟');
    assert.equal(data.spark.candidates[0].source,'当前世界');
    assert.equal(data.appsData.encounter.saved[0].name,'林青');
    assert.deepEqual(data.appsData.relationships.stars,['林青']);
});
