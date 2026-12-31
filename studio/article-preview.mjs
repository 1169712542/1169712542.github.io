// Render only into an isolated, script-free frame. Source links never navigate the editor.
const layout = `<!doctype html><html lang="zh-CN"><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">
<style>
* { box-sizing:border-box }
body { margin:0; font-family:'DM Sans','PingFang SC','Microsoft YaHei',sans-serif; color:#18231f; background:#f2f2ed }
main { max-width:720px; margin:auto; overflow-wrap:anywhere; padding:clamp(24px,6vw,48px) 7% 70px }
body:not(.space-reader) .sky-art { display:none }
.sky-art::before { content:'';position:absolute;inset:0;background-image:radial-gradient(#9ee4ff52 .7px,transparent 1px),radial-gradient(#9ee4ff40 .6px,transparent 1px),radial-gradient(#9ee4ff36 .8px,transparent 1px);background-size:137px 211px,207px 121px,311px 187px }
body:not(.space-reader) header { margin-bottom:52px }
small { color:#0b6047; font:11px/1.5 monospace; letter-spacing:.09em }
body:not(.space-reader) h1 { margin:18px 0 14px; font-size:clamp(38px,7vw,62px); line-height:1.2; letter-spacing:-.06em }
body:not(.space-reader) header p { color:#68716b; font-size:16px; line-height:1.8; margin:0 0 16px }
header p:empty { display:none }
header > time { color:#68716b; font-size:11px }
article:empty:before { content:'开始写作后，排版会显示在这里。'; opacity:.6; font-size:14px }
</style></head><body>
<div class="sky-art" aria-hidden="true"><div class="planet"><i></i></div></div>
<main><header><div class="reader-meta"><span></span><time></time></div>
<small>WRITING / NOTE</small><h1></h1><p></p><time></time></header><article class="prose"></article></main>
</body></html>`;

export function createArticlePreview(frame, status, api) {
  let timer,
    version = 0,
    ready,
    doc,
    previous,
    space = false;

  async function init() {
    const { css } = await api('markdown-style');
    const loaded = new Promise((resolve) => frame.addEventListener('load', resolve, { once: true }));
    frame.srcdoc = layout;
    await loaded;
    doc = frame.contentDocument;
    const style = doc.createElement('style');
    style.textContent = css;
    doc.head.prepend(style);
    for (const event of ['click', 'auxclick', 'submit'])
      doc.addEventListener(event, (e) => e.preventDefault());
    theme(space);
  }
  function theme(isSpace) {
    space = isSpace;
    if (!doc) return;
    doc.body.classList.toggle('space-reader', space);
    doc.querySelector('header').classList.toggle('reader-title', space);
    doc.querySelector('.reader-meta').style.display = space ? 'flex' : 'none';
    doc.querySelector('small').hidden = space;
    doc.querySelector('header > time').hidden = space;
  }
  function update(article, settings, delay = 0) {
    clearTimeout(timer);
    const current = ++version;
    if (!article) {
      frame.hidden = true;
      status.textContent = '请新建文章';
      return;
    }
    frame.hidden = false;
    const switched = article !== previous && previous?.slug !== article.slug;
    if (switched) status.textContent = '加载中…';
    timer = setTimeout(async () => {
      try {
        ready ??= init().catch((error) => {
          ready = null;
          throw error;
        });
        const [{ html }] = await Promise.all([api('markdown', { text: article.body }), ready]);
        if (current !== version) return;
        const header = doc.querySelector('header');
        header.querySelector('span').textContent = settings.writingTitle;
        header.querySelector('h1').textContent = article.title || '未命名文章';
        header.querySelector('p').textContent = article.description;
        header.querySelector('.reader-meta time').textContent = article.pubDate;
        header.querySelector('header > time').textContent = article.pubDate
          ? article.pubDate.split('-').map(Number).join('/')
          : '';
        const template = doc.createElement('template');
        template.innerHTML = html;
        template.content
          .querySelectorAll('script,style,link,meta,base,iframe,object,embed,form,svg')
          .forEach((node) => node.remove());
        template.content
          .querySelectorAll('img')
          .forEach((img) => img.replaceWith('[图片 · ' + (img.alt || '整站中查看') + ']'));
        template.content.querySelectorAll('a').forEach((a) => a.removeAttribute('href'));
        const root = doc.scrollingElement;
        const bottom = root.scrollTop > 0 && root.scrollHeight - root.clientHeight - root.scrollTop < 3;
        doc.querySelector('article').replaceChildren(template.content);
        if (switched) root.scrollTop = 0;
        else if (bottom) root.scrollTop = root.scrollHeight;
        previous = article;
        status.textContent = article.draft ? '本地草稿 · 仅自己可见' : '与正文同步';
      } catch (e) {
        if (current === version) status.textContent = '预览失败 · ' + e.message;
      }
    }, delay);
  }
  function syncScroll(area) {
    if (!doc || area.scrollHeight <= area.clientHeight) return;
    const root = doc.scrollingElement;
    root.scrollTop =
      ((root.scrollHeight - root.clientHeight) * area.scrollTop) / (area.scrollHeight - area.clientHeight);
  }
  return { update, theme, syncScroll };
}
