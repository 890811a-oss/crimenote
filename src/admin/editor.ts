// 블록 편집기: '/' 메뉴, 빈 줄의 '+' 버튼, 선택 시 서식 툴바
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Image from '@tiptap/extension-image';
import Placeholder from '@tiptap/extension-placeholder';
import TurndownService from 'turndown';
import { marked } from 'marked';

// 저장은 마크다운, 편집은 HTML로 합니다.
const td = new TurndownService({ headingStyle: 'atx', bulletListMarker: '-', hr: '---', emDelimiter: '*', strongDelimiter: '**', codeBlockStyle: 'fenced' });
td.addRule('strike', { filter: ['s', 'del'] as any, replacement: (c) => `~~${c}~~` });
td.addRule('listParagraph', {
  filter: (node) => node.nodeName === 'P' && node.parentNode?.nodeName === 'LI',
  replacement: (c, node) => (node.nextSibling ? c + '\n' : c),
});
export const htmlToMarkdown = (html: string) =>
  td.turndown(html).replace(/\n{3,}/g, '\n\n').replace(/^(\s*[-*]|\s*\d+\.)\s{2,}/gm, '$1 ').trim();
export const markdownToHtml = (md: string) => marked.parse(md || '', { async: false, gfm: true, breaks: false }) as string;

export type BlockDef = { id: string; name: string; icon: string; keys: string; run: (ed: Editor) => void };

export function createBlockEditor(opts: {
  mount: HTMLElement;
  canvas: HTMLElement;
  markdown: string;
  onChange: () => void;
  onImage: () => void;
}) {
  const { mount, canvas, onChange, onImage } = opts;

  const editor = new Editor({
    element: mount,
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3, 4] },
        underline: false,
        code: false,
        codeBlock: false,
        link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
      }),
      Image.configure({ inline: false }),
      Placeholder.configure({ placeholder: "'/'를 입력해 블록 선택 — 또는 바로 글을 쓰세요" }),
    ],
    content: markdownToHtml(opts.markdown || ''),
    onUpdate: () => {
      onChange();
      refresh();
    },
    onSelectionUpdate: () => refresh(),
    onBlur: () => setTimeout(() => {
      if (!canvas.contains(document.activeElement)) hideBubble();
    }, 150),
  });

  const blocks: BlockDef[] = [
    { id: 'p', name: '문단', icon: '¶', keys: '문단 paragraph p', run: (e) => e.chain().focus().setParagraph().run() },
    { id: 'h2', name: '제목 2 (소제목)', icon: 'H2', keys: '제목 소제목 heading h2', run: (e) => e.chain().focus().setHeading({ level: 2 }).run() },
    { id: 'h3', name: '제목 3', icon: 'H3', keys: '제목 heading h3', run: (e) => e.chain().focus().setHeading({ level: 3 }).run() },
    { id: 'ul', name: '목록', icon: '•', keys: '목록 리스트 list ul', run: (e) => e.chain().focus().toggleBulletList().run() },
    { id: 'ol', name: '번호 목록', icon: '1.', keys: '번호 목록 ol number', run: (e) => e.chain().focus().toggleOrderedList().run() },
    { id: 'quote', name: '인용', icon: '❝', keys: '인용 quote', run: (e) => e.chain().focus().toggleBlockquote().run() },
    { id: 'img', name: '이미지', icon: '▣', keys: '이미지 사진 그림 image photo', run: () => onImage() },
    { id: 'hr', name: '구분선', icon: '—', keys: '구분선 선 hr divider', run: (e) => e.chain().focus().setHorizontalRule().run() },
  ];

  // ---- '+' 버튼 (빈 줄 왼쪽) ----
  const plus = document.createElement('button');
  plus.type = 'button';
  plus.className = 'block-plus hidden';
  plus.title = '블록 추가';
  plus.textContent = '+';
  canvas.appendChild(plus);
  plus.addEventListener('mousedown', (e) => {
    e.preventDefault();
    editor.chain().focus().insertContent('/').run();
  });

  // ---- '/' 메뉴 ----
  const menu = document.createElement('div');
  menu.className = 'slash-menu hidden';
  canvas.appendChild(menu);
  let menuItems: BlockDef[] = [];
  let menuSel = 0;

  function slashQuery(): string | null {
    const { $from, empty } = editor.state.selection;
    if (!empty || $from.parent.type.name !== 'paragraph') return null;
    const text = $from.parent.textContent;
    if ($from.parentOffset !== text.length) return null;
    const m = text.match(/^\/(\S*)$/);
    return m ? m[1] : null;
  }

  function posOf(from: number) {
    const c = editor.view.coordsAtPos(from);
    const box = canvas.getBoundingClientRect();
    return { top: c.top - box.top + canvas.scrollTop, left: c.left - box.left + canvas.scrollLeft, bottom: c.bottom - box.top + canvas.scrollTop };
  }

  function renderMenu(q: string) {
    const ql = q.toLowerCase();
    menuItems = blocks.filter((b) => !ql || b.keys.toLowerCase().includes(ql) || b.name.includes(q));
    if (menuSel >= menuItems.length) menuSel = 0;
    menu.innerHTML = menuItems.length
      ? menuItems.map((b, i) => `<button type="button" data-i="${i}" class="${i === menuSel ? 'sel' : ''}"><span class="bi">${b.icon}</span>${b.name}</button>`).join('')
      : '<div class="none">일치하는 블록이 없습니다</div>';
    const p = posOf(editor.state.selection.from);
    menu.style.top = p.bottom + 6 + 'px';
    menu.style.left = Math.max(0, p.left - 8) + 'px';
    menu.classList.remove('hidden');
  }

  function closeSlash() {
    menu.classList.add('hidden');
    menuSel = 0;
  }
  function applyBlock(b: BlockDef) {
    const q = slashQuery();
    if (q !== null) {
      const { $from } = editor.state.selection;
      editor.chain().focus().deleteRange({ from: $from.start(), to: $from.pos }).run();
    }
    closeSlash();
    b.run(editor);
  }
  menu.addEventListener('mousedown', (e) => {
    const t = (e.target as HTMLElement).closest('button');
    if (!t) return;
    e.preventDefault();
    applyBlock(menuItems[Number(t.dataset.i)]);
  });
  editor.view.dom.addEventListener('keydown', (e: KeyboardEvent) => {
    if (menu.classList.contains('hidden')) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (!menuItems.length) return;
      menuSel = (menuSel + (e.key === 'ArrowDown' ? 1 : -1) + menuItems.length) % menuItems.length;
      renderMenu(slashQuery() ?? '');
    } else if (e.key === 'Enter') {
      if (menuItems[menuSel]) {
        e.preventDefault();
        e.stopPropagation();
        applyBlock(menuItems[menuSel]);
      }
    } else if (e.key === 'Escape') {
      closeSlash();
    }
  }, true);

  // ---- 서식 툴바 (글자를 선택하면 표시) ----
  const bubble = document.createElement('div');
  bubble.className = 'bubble hidden';
  bubble.innerHTML = `
    <button type="button" data-a="bold" title="굵게"><b>B</b></button>
    <button type="button" data-a="italic" title="기울임"><i>I</i></button>
    <button type="button" data-a="strike" title="취소선"><s>S</s></button>
    <button type="button" data-a="link" title="링크">🔗</button>
    <button type="button" data-a="h2" title="제목 2">H2</button>
    <button type="button" data-a="h3" title="제목 3">H3</button>
    <button type="button" data-a="quote" title="인용">❝</button>`;
  canvas.appendChild(bubble);
  bubble.addEventListener('mousedown', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    e.preventDefault();
    const c = editor.chain().focus();
    switch (b.dataset.a) {
      case 'bold': c.toggleBold().run(); break;
      case 'italic': c.toggleItalic().run(); break;
      case 'strike': c.toggleStrike().run(); break;
      case 'h2': c.toggleHeading({ level: 2 }).run(); break;
      case 'h3': c.toggleHeading({ level: 3 }).run(); break;
      case 'quote': c.toggleBlockquote().run(); break;
      case 'link': {
        const prev = editor.getAttributes('link').href || '';
        const url = window.prompt('링크 주소를 입력하세요 (비우면 링크 해제)', prev);
        if (url === null) break;
        if (!url.trim()) editor.chain().focus().extendMarkRange('link').unsetLink().run();
        else editor.chain().focus().extendMarkRange('link').setLink({ href: url.trim() }).run();
        break;
      }
    }
    refresh();
  });
  function hideBubble() {
    bubble.classList.add('hidden');
  }

  function refresh() {
    const q = slashQuery();
    if (q !== null) renderMenu(q);
    else closeSlash();

    const { selection } = editor.state;
    const { $from, empty } = selection;
    // '+' 버튼: 비어 있는 문단에 커서가 있을 때
    if (empty && $from.parent.type.name === 'paragraph' && $from.parent.content.size === 0 && editor.isFocused) {
      const p = posOf($from.pos);
      plus.style.top = p.top - 2 + 'px';
      plus.style.left = Math.max(0, p.left - 44) + 'px';
      plus.classList.remove('hidden');
    } else {
      plus.classList.add('hidden');
    }
    // 서식 툴바
    if (!empty && editor.isFocused && selection.constructor.name !== 'NodeSelection') {
      const p = posOf(selection.from);
      bubble.style.top = Math.max(0, p.top - 50) + 'px';
      bubble.style.left = Math.max(0, p.left - 10) + 'px';
      bubble.classList.remove('hidden');
      const on = (a: string, v: boolean) => bubble.querySelector(`[data-a="${a}"]`)?.classList.toggle('on', v);
      on('bold', editor.isActive('bold'));
      on('italic', editor.isActive('italic'));
      on('strike', editor.isActive('strike'));
      on('link', editor.isActive('link'));
      on('h2', editor.isActive('heading', { level: 2 }));
      on('h3', editor.isActive('heading', { level: 3 }));
      on('quote', editor.isActive('blockquote'));
    } else {
      hideBubble();
    }
  }
  editor.on('focus', refresh);
  editor.on('blur', () => setTimeout(() => {
    plus.classList.add('hidden');
    closeSlash();
  }, 150));
  canvas.addEventListener('scroll', () => {
    hideBubble();
    plus.classList.add('hidden');
  });

  return { editor, blocks, getMarkdown: () => htmlToMarkdown(editor.getHTML()) };
}
