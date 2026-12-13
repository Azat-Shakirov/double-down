'use strict';
const fs=require('fs');
const { runBatch, summarize } = require('../src/sim');
const { cfgFrom } = require('../src/tune');
const f=(x,w=5)=>(x==null?'-':(+x).toFixed(1)).padStart(w);
const N=+process.argv[3]||40000, SEED=4200000;
const name=process.argv[2]; const t=JSON.parse(fs.readFileSync(__dirname+'/../config/tuned_'+name+'.json'));
const cfg=cfgFrom(t.x,t.extra);
console.log(name,JSON.stringify(t.x));
const modes=t.nc===3?['3','4']:['2pr','3b','4b'];
for(const m of modes){const s=summarize(runBatch(cfg,m,N,SEED),m);
 console.log(' mode',m.padEnd(3),'P/M/R',f(s.winRate.poor),f(s.winRate.middle),f(s.winRate.rich),'| seat',s.seatWin.join('/').padEnd(17),'| lift',f(s.everGovWinRate-s.everGovBaseline),'| vacant%',f(s.noGovPct),'| early%',f(s.early),'| bankr/g',f((s.bankruptPerGame.poor+s.bankruptPerGame.middle+s.bankruptPerGame.rich),4),'| tax/g',s.taxPerGame);
 if(m==='3'||m==='3b'){console.log('   fingerprint per appearance:');for(const c of ['poor','middle','rich']){const p=s.fingerprint[c];if(p&&p.props!==undefined&&(s.winRate[c]!=null))console.log('    ',c.padEnd(6),'props',f(p.props),'offices',f(p.offices),'bought',f(p.bought),'trades',f(p.trades),'rentIn',f(p.rentIn,6),'rentOut',f(p.rentOut,6),'taxPaid',f(p.taxPaid),'taxIn',f(p.taxIn),'| govRounds share',s.govRoundShare[c]);}}
}
