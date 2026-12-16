import {test} from 'node:test';
import assert from 'node:assert/strict';
import {baseFromContext,authorizedLink,validateNews,matchNews,headlineTone} from '../news.mjs';
const time=Date.parse('2026-12-16T04:35:00Z');
const feed={schema:1,checkedAt:'2026-12-16T04:31:00Z',sources:{'DL News':{status:'ok'}},articles:[
 {title:'XRP rallies',source:'DL News',url:'https://www.dlnews.com/news/xrp',publishedAt:'2026-12-16T04:30:00Z',tags:['Ripple']},
 {title:'Unknown',source:'DL News',url:'https://www.dlnews.com.example/news',publishedAt:'2026-12-16T04:30:00Z'},
 {title:'Old',source:'DL News',url:'https://www.dlnews.com/news/old',publishedAt:'2026-11-15T04:30:00Z'},
]};
test('rejects altered outlet links and future or expired stories',()=>{
 assert.equal(authorizedLink('DL News','https://dlnews.com.example/a'),false);
 assert.equal(authorizedLink('unknown','https://cointelegraph.com/news/a'),false);
 assert.equal(validateNews(feed,time).articles.length,1);
 assert.equal(validateNews(feed,time).errorCount,2);
 assert.throws(()=>validateNews({...feed,checkedAt:'2027-12-16T04:31:00Z'},time));
});
test('selects coin, distinguishes similarly spelled common words and expiry contract',()=>{
 assert.equal(baseFromContext({symbol:'BTCUSD_PERP'}),'BTC');
 assert.equal(baseFromContext({symbol:'SOLUSDT',base:'sol'}),'SOL');
 assert.equal(matchNews({title:'Ripple surpasses...',tags:[]},'XRP'),true);
 assert.equal(matchNews({title:'The open interest falls',tags:[]},'OP'),false);
 assert.equal(matchNews({title:'Policy near deadline',tags:[]},'NEAR'),false);
 assert.equal(matchNews({title:'Price drops',tags:['Ethereum']},'ETH'),true);
});
test('describes literal words without inventing sentiment from mixed or absent wording',()=>{
 assert.equal(headlineTone('XRP rises'),'상승 표현');
 assert.equal(headlineTone('SOL drops'),'하락 표현');
 assert.equal(headlineTone('BTC rises as Ethereum drops'),'명확한 방향 없음');
 assert.equal(headlineTone('DL News reports industry updates'),'명확한 방향 없음');
});

test('mounted panel shows real fixture only, switches coin and recent view',async()=>{
 const {mountNews}=await import('../news.mjs');
 class FakeNode {
  constructor(){this.children=[];this.events={};this.attrs={};}
  append(...children){this.children.push(...children)}
  replaceChildren(...children){this.children=children}
  setAttribute(k,v){this.attrs[k]=v}
  addEventListener(k,v){this.events[k]=v}
 }
 const root=new FakeNode();root.ownerDocument={createElement:()=>new FakeNode()};
 const now=new Date().toISOString();
 let context={base:'XRP'};
 const verified={schema:1,checkedAt:now,sources:{'DL News':{status:'ok'}},
   articles:[{...feed.articles[0],publishedAt:now}]};
 const panel=mountNews({root,getContext:()=>context,fetcher:async(url,opts)=>{
  assert.match(String(url),/data\/public-news.json$/);assert.equal(opts.credentials,'omit');
  return {ok:true,json:async()=>verified};
 }});
 await new Promise(setImmediate);
 const [buttons,status,explanation,articles]=root.children;
 assert.match(status.textContent,/XRP 관련 1건/);
 assert.match(explanation.textContent,/신뢰도는 낮/);
 assert.equal(articles.children[0].children[0].href,'https://www.dlnews.com/news/xrp');
 context={base:'ETH'};panel.updateContext();
 assert.match(status.textContent,/ETH 관련 0건/);
 buttons.children[1].events.click();
 assert.match(status.textContent,/전체 1건/);
});
