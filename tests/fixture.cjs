// A synthetic six-generation tree shared by the model, UI and Windows tests.
const path = require('node:path');
const fs = require('node:fs');

function fixture(portrait='') {
  const P={}, UNIONS=[];
  for(let i=1;i<=63;i++) {
    const level=Math.floor(Math.log2(i)), gen=5-level, year=1850+level*28;
    const a='m'+i,b='f'+i;
    const x=(i-2**level)*400;
    P[a]={n:'Орлов Алексей '+i,g:'m',gen,x,d:year+' — '+(year<1940?year+71:''),pl:'Пример',note:'Тестовая запись '+i};
    P[b]=i===2?{u:1,g:'f',gen,x:x+100}:{n:'Орлова Анна '+i,g:'f',gen,x:x+100,d:(year+1)+' — '+(year<1940?year+76:'')};
    if(portrait) {
      P[a].img=portrait;
      if(i===1) P[b].img=portrait;
    }
    if(i<32) UNIONS.push({a,b,kids:['m'+i*2,'m'+(i*2+1)]});
    else P[a].sp=[b];
  }
  return {meta:{title:'Тестовая семья',version:1},P,UNIONS};
}
async function writeFixture(){
  const folder=path.resolve(__dirname,'../out/fixture');
  fs.mkdirSync(folder,{recursive:true});
  const icon=await require('sharp')(path.resolve(__dirname,'../sprout.svg')).resize(128).png().toBuffer();
  const file=path.join(folder,'example.drevo.json');
  fs.writeFileSync(file,JSON.stringify(fixture('data:image/png;base64,'+icon.toString('base64'))));
  return file;
}
module.exports={fixture,writeFixture};
