// Exercise the visible commands on both the 1.4.0 trial and the consolidated menu.
export async function clickBoard(page,selector){
 const p=page.locator(selector).first()
 if(await p.isVisible())return p.click()
 if(selector==='#atgTools'&&!(await p.count())){
  const more=page.locator('#moreTools');if(await more.isVisible()&&await more.getAttribute('aria-expanded')!=='true')await more.click()
  return
 }
 if(selector==='#courses'){
  if(await p.count())return p.click()
  await clickBoard(page,'#examples')
  return
 }
 if(selector==='#png'){
  await page.locator('#docs').click()
  await page.locator('#pop #pngAll').waitFor()
  return
 }
 if(['#new','#import','#export','#examples','#openBoards','#pngAll','#pngSelection'].includes(selector)){
  await page.locator('#docs').click()
  return page.locator('#pop '+selector).first().click()
 }
 if(selector.startsWith('[data-doc') || selector.startsWith('#pop [data-doc')){
  const open=page.locator('#pop #openBoards')
  if(await open.isVisible())await open.click()
 }
 return p.click()
}
export async function createExpression(page,id){
 const select='[data-atg-create="'+id+'"]'
 if(await page.locator('#atgTools').isVisible()){
  await page.locator('#atgTools').click()
  return page.locator('#pop '+select).click()
 }
 const more=page.locator('#moreTools')
 if(await more.isVisible()){if(await more.getAttribute('aria-expanded')!=='true')await more.click();return page.locator('#pop '+select).click()}
 const direct=page.locator('#tools '+select+':visible')
 if(await direct.count())return direct.first().click()
 const group={T1:'visual',T2:'objects',T3:'objects',T4:'visual',T5:'compute',T6:'compute',T7:'visual',T8:'experiment',T9:'visual'}[id]
 await page.locator('#tools [data-atg-group="'+group+'"]').click()
 return page.locator('#pop '+select).click()
}
