// One entry across the multipage portfolio. Home and Work own the shared living scene.
import{projects}from'./project-registry.js?v=22';
// The local two-island review uses the approved populated Transit build.
if (['localhost','127.0.0.1','[::1]','arnanmuflihadi.github.io'].includes(location.hostname)) {
  const url = new URL(location.href);
  for (const [key,value] of Object.entries({
    'dev-town':'s2f','town-layout':'reset-final','town-props':'cc0',
    'town-guild':'r0c2','town-story':'r0e1','town-skyport':'r0c3',
    'town-skyport-polish':'r0c3-1','wilderness':'r0f1','wildlife':'r0f2','nature':'r0f2',
  })) if (!url.searchParams.has(key)) url.searchParams.set(key,value);
  history.replaceState(history.state,'',url);
}
const integrated=['','index.html','atlas-landscape.html','portfolio.html'].includes(location.pathname.split('/').pop());
if(integrated){import('./living-atlas-controller.js?v=island-scroll-3').then(({bootLivingAtlas})=>bootLivingAtlas());}
else{
  const current=projects.find(p=>location.pathname.endsWith('/'+p.caseStudyUrl));
  const link=document.createElement('a');link.className='atlas-mode-switch';link.href=`index.html?${current?'project='+current.id:''}`;link.textContent='Living atlas';
  const nav=document.querySelector('[data-site-nav]');if(nav)nav.insertBefore(link,nav.querySelector('[data-theme-toggle]'));
}
