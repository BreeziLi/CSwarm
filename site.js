const one = id => document.getElementById(id)
const lang = new URL(location).searchParams.get("lang") || navigator.language
const zh = /^zh/i.test(lang)
const local = (en,cn) => zh ? cn : en
const home = 'https://github.com/BreeziLi/CSwarm'
if (zh) {
  document.documentElement.lang = 'zh-CN'
  document.title = 'CSwarm · 在 Codex 里开启蜂群模式'
  for (const el of document.querySelectorAll('[data-zh]')) el.textContent=el.dataset.zh
  for (const el of document.querySelectorAll('[data-alt]')) el.alt=el.dataset.alt
  for (const el of document.querySelectorAll('.guide')) el.href=home+'/blob/main/README.zh-CN.md#快速开始'
  one('lang').textContent='English'
  document.querySelector('.steps').setAttribute('aria-label','回放步骤')
}
one('lang').onclick = () => {
  const url=new URL(location)
  url.searchParams.set('lang',zh?'en':'zh')
  location.assign(url)
}
const modal=document.querySelector('dialog'), film=document.querySelector('video')
one('play').onclick=()=>{
  modal.showModal()
  if (!film.src) film.src='cswarm.mp4'
  film.play().catch(()=>{})
}
modal.onclose=()=>film.pause()
modal.onclick=e=>{if (e.target===modal) modal.close()}

const stages=[
  [6,local('The first version checks out.','第一版说明和功能一致。'),
    local('The team built a side panel. It opens when work starts or resumes. The tester verified both cases, and the lead approved the instructions.','团队做了一个右侧看板，组队或继续任务都会自动打开。测试员验证了两种情况，主控也通过了操作说明。'),
    local('Change the requirement →','改一条需求 →')],
  [10,local('Keep the panel closed.','关掉看板后，别再弹了。'),
    local('The panel keeps interrupting people. Design changes the rule and the developer replaces revision #3 with #10. The README still cites #3.','看板反复弹出打断了工作。设计改了规则，开发在第 10 条消息里交付了新版代码。README 仍然引用旧版。'),
    local('See what needs review →','检查哪些交付需要复核 →')],
  [12,local('One approval needs another look.','代码测试通过，文档还得改。'),
    local('The new code passed testing. Only two of three current deliverables count as approved. The lead asks @docs to replace “continue” with “reopen the panel.” CSwarm checks recorded dependencies, not file contents.','当前三项交付中，两项通过。主控让 @docs 把“继续”改成“重新打开看板”。CSwarm 根据已记录的版本引用提示复查，文件内容仍需核对。'),
    local('Replay from the start ↺','从头回放 ↺')]
]
const steps=[...document.querySelectorAll('[data-stage]')]
function show(i){
  const [event,headline,story,next]=stages[i]
  for (const [j,btn] of steps.entries()) btn.setAttribute('aria-pressed',String(i===j))
  one('event').textContent=local('EVENT #','回放至 #')+event+' / 12'
  one('headline').textContent=headline
  one('story').textContent=story
  one('next').textContent=next
  one('next').onclick=()=>show((i+1)%3)
  one('codeid').textContent=['#3 · '+local('Approved','已通过'),'#10 · '+local('Revised','已修改'),'#10 · '+local('Tests passed','测试通过')][i]
  one('code').textContent=i===0?local('Open the panel on start and resume.','新建团队或继续任务时打开看板。'):local('After dismissal, keep the panel closed on resume.','同队关掉看板后，继续任务不再弹出。')
  one('dep').textContent=i===0?local('README based on #3','README 引用 #3'):local('README still cites #3, replaced by #10','README 仍引用 #3，代码已更新至 #10')
  one('docid').textContent='#5 · '+(i===0?local('Approved','已通过'):local('Upstream changed','上游有变'))
  one('doc').textContent=local('Say “continue” to open the panel again.','关掉看板后，说一句“继续”就会自动重开。')
  document.querySelector('.trace').classList.toggle('changed',i>0)
}
steps.forEach((el,i)=>{el.onclick=()=>show(i)})
show(0)
