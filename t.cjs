const {chromium}=require('playwright');
(async()=>{const b=await chromium.launch();
for(const [nm,w,h,m] of [['pc',1280,900,false],['phone',390,844,true]]){
const p=await b.newPage({viewport:{width:w,height:h},deviceScaleFactor:m?2:1,isMobile:m,hasTouch:m,colorScheme:'light'});
p.on('pageerror',e=>console.log('ERR',e.message));
await p.goto('file:///home/claude/quest/dist/quest-demo.html');await p.waitForTimeout(900);
await p.evaluate(()=>location.hash='#shop');await p.waitForTimeout(700);
await p.click('.rgrid .rcard[data-act="redit"]');await p.waitForTimeout(500);
await p.screenshot({path:`/home/claude/work/retro/rp_${nm}_1.png`});
const fc=p.waitForEvent('filechooser');await p.click('.cvbox');const f=await fc;await f.setFiles('/home/claude/work/retro/tall.jpg');await p.waitForTimeout(800);
await p.click('.cvbox');await p.waitForTimeout(300);
await p.screenshot({path:`/home/claude/work/retro/rp_${nm}_2.png`});
await p.click('[data-act="cvadj"]');await p.waitForTimeout(300);
const bb=await (await p.$('.cvbox.adj')).boundingBox();
await p.mouse.move(bb.x+bb.width/2,bb.y+bb.height/2);await p.mouse.down();await p.mouse.move(bb.x+bb.width/2,bb.y+bb.height/2+90,{steps:6});await p.mouse.up();
await p.screenshot({path:`/home/claude/work/retro/rp_${nm}_3.png`});
console.log(nm,'pos',await p.$eval('.cvbox.adj',e=>e.dataset.pos));
await p.click('[data-act="cvadj"]');await p.waitForTimeout(300);
await p.click('.sheet button:has-text("저장")');await p.waitForTimeout(800);
console.log(nm,'card style',await p.$eval('.rgrid .rcard .rimg',e=>e.getAttribute('style')));
const g=await (await p.$('.rgrid')).boundingBox();
await p.screenshot({path:`/home/claude/work/retro/rp_${nm}_4.png`,clip:{x:g.x-6,y:g.y-6,width:Math.min(g.width+12,w),height:Math.min(g.height+12,360)}});
await p.close();}
await b.close();})();
