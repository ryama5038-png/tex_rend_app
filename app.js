'use strict';

(() => {
  const STORAGE_KEY_TEXT = 'yu_sci_tex_preview_text_v1';
  const STORAGE_KEY_MODE = 'yu_sci_tex_preview_mode_v1';
  const STORAGE_KEY_WIDTH = 'yu_sci_tex_preview_width_v1';
  const DEBOUNCE_MS = 220;

  const SAMPLE_TEXT = `山口大学理学部コラム：ガウス積分と極座標変換

自然科学のさまざまな場面で登場するガウス積分は、正規分布の規格化などに欠かせない重要な公式です。

1. インライン数式の確認
本番環境では \\( I = \\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx \\) のようにバックスラッシュと丸括弧で囲んだ数式のみが変換されます。
一方、うっかり $I^2 = \\pi$ のようにドル記号1つで書いてしまうと、本番サイトでは数式にならずそのまま表示されます（上部の警告ボタンから一括変換できます）。

2. ディスプレイ数式と複数行の式変形
まず、積分の2乗を2重積分として表します。
\\[
I^2 = \\left( \\int_{-\\infty}^{\\infty} e^{-x^2}\\,dx \\right)\\left( \\int_{-\\infty}^{\\infty} e^{-y^2}\\,dy \\right)
\\]

極座標 \\( x = r\\cos\\theta,\\; y = r\\sin\\theta \\)（ヤコビアン \\( r \\)）を用いると、次のように計算できます。
\\begin{align}
I^2 &= \\int_{0}^{2\\pi} \\int_{0}^{\\infty} e^{-r^2} r\\,dr\\,d\\theta \\\\
    &= 2\\pi \\left[ -\\frac{1}{2} e^{-r^2} \\right]_{0}^{\\infty} \\\\
    &= \\pi
\\end{align}

したがって、\\( I = \\sqrt{\\pi} \\) が得られます。

3. スマホ幅（375px）でのはみ出し確認用サンプル
長いディスプレイ数式はPC幅では収まっても、スマホ幅では横にはみ出すことがあります。プレビュー上部の「スマホ (375px)」ボタンで確認してみてください。
\\[
f(x) = a_0 + a_1 x + a_2 x^2 + a_3 x^3 + a_4 x^4 + a_5 x^5 + a_6 x^6 + a_7 x^7 + a_8 x^8 + \\cdots + a_n x^n
\\]`;

  const SNIPPETS = {
    inline: { text: '\\(  \\)', cursorOffset: 3 },
    display: { text: '\\[\n  \n\\]', cursorOffset: 5 },
    align: { text: '\\begin{align}\n  &= \n\\end{align}', cursorOffset: 16 },
    frac: { text: '\\frac{}{}', cursorOffset: 6 },
    sum: { text: '\\sum_{i=1}^{n} ', cursorOffset: 15 },
    int: { text: '\\int_{a}^{b} \\,dx', cursorOffset: 13 }
  };

  // DOM要素
  const textarea = document.getElementById('tex-input');
  const inputModeSelect = document.getElementById('input-mode');
  const previewFrame = document.getElementById('preview-frame');
  const previewOutput = document.getElementById('preview-output');
  const mathjaxStatusEl = document.getElementById('mathjax-status');
  const autosaveStatusEl = document.getElementById('autosave-status');
  const charCountEl = document.getElementById('char-count');
  const lineCountEl = document.getElementById('line-count');
  const renderTimeEl = document.getElementById('render-time');
  const currentWidthLabelEl = document.getElementById('current-width-label');

  // 診断アラート要素
  const diagDollarEl = document.getElementById('diag-dollar');
  const dollarCountEl = document.getElementById('dollar-count');
  const btnConvertDollar = document.getElementById('btn-convert-dollar');

  const diagErrorEl = document.getElementById('diag-error');
  const errorCountEl = document.getElementById('error-count');
  const errorSummaryEl = document.getElementById('error-summary');

  const diagOverflowEl = document.getElementById('diag-overflow');
  const overflowWidthLabelEl = document.getElementById('overflow-width-label');
  const overflowCountEl = document.getElementById('overflow-count');

  // ボタン
  const btnSample = document.getElementById('btn-sample');
  const btnCopy = document.getElementById('btn-copy');
  const btnClear = document.getElementById('btn-clear');
  const snippetButtons = document.querySelectorAll('[data-snippet]');
  const widthButtons = document.querySelectorAll('[data-width]');

  let debounceTimer = null;
  let renderSeq = 0;
  let renderChain = Promise.resolve();
  let mathJaxState = 'loading'; // 'loading' | 'ready' | 'error'
  let currentWidthLabel = 'PC記事幅 (760px)';

  // ------------------------------------------------------------------------
  // ストレージ操作（file:// やプライベートモードでも安全にフォールバック）
  // ------------------------------------------------------------------------
  function safeGetStorage(key) {
    try {
      return window.localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function safeSetStorage(key, value) {
    try {
      window.localStorage.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  }

  // ------------------------------------------------------------------------
  // HTMLエスケープ・簡易サニタイズ
  // ------------------------------------------------------------------------
  function escapeHtml(str) {
    return str
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function sanitizeWordPressHtml(rawHtml) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(rawHtml, 'text/html');
    const forbiddenTags = ['script', 'iframe', 'object', 'embed', 'style', 'link', 'meta'];
    forbiddenTags.forEach((tag) => {
      doc.querySelectorAll(tag).forEach((el) => el.remove());
    });

    doc.body.querySelectorAll('*').forEach((el) => {
      for (const attr of Array.from(el.attributes)) {
        const name = attr.name.toLowerCase();
        const val = attr.value.trim().toLowerCase();
        if (name.startsWith('on') || ((name === 'href' || name === 'src') && val.startsWith('javascript:'))) {
          el.removeAttribute(attr.name);
        }
      }
    });

    return doc.body.innerHTML;
  }

  // ------------------------------------------------------------------------
  // 本文＋TeXモード：数式ブロックを保護しながら段落・改行をHTML化
  // ------------------------------------------------------------------------
  const MATH_BLOCK_REGEX = /(\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\begin\{([a-zA-Z0-9*]+)\}[\s\S]*?\\end\{\2\}|\\\([\s\S]*?\\\))/g;

  function formatPlainTextWithTeX(rawText) {
    if (!rawText.trim()) {
      return '<p class="preview-placeholder">上の入力欄に文章やTeXコードを入力すると、ここにリアルタイムでレンダリング結果が表示されます。</p>';
    }

    const tokens = [];
    let placeholderIndex = 0;

    // 改行やHTMLエスケープで壊れないよう、有効なTeXブロックを一時トークンへ退避
    const protectedText = rawText.replace(MATH_BLOCK_REGEX, (match) => {
      const isDisplay = !match.startsWith('\\(');
      const token = `@@MATH_TOKEN_${placeholderIndex}@@`;
      placeholderIndex += 1;
      tokens.push({
        token,
        isDisplay,
        escaped: escapeHtml(match)
      });
      return token;
    });

    const paragraphs = protectedText.split(/\n{2,}/);
    const htmlParagraphs = paragraphs.map((para) => {
      const trimmed = para.replace(/^\n+|\n+$/g, '');
      if (!trimmed) return '';

      let html = escapeHtml(trimmed).replace(/\n/g, '<br>');

      for (const item of tokens) {
        if (html.includes(item.token)) {
          if (item.isDisplay) {
            html = html.replace(new RegExp(`(?:<br>)?${item.token}(?:<br>)?`, 'g'), item.escaped);
          } else {
            html = html.split(item.token).join(item.escaped);
          }
        }
      }

      return `<p>${html}</p>`;
    });

    return htmlParagraphs.filter(Boolean).join('\n');
  }

  // ------------------------------------------------------------------------
  // 無効なインライン数式 $...$ の検出・変換（$$...$$ と \$ は除外）
  // ------------------------------------------------------------------------
  function findInlineDollarSpans(text) {
    const spans = [];
    const len = text.length;
    let i = 0;

    while (i < len) {
      const ch = text[i];

      // バックスラッシュによるエスケープ（\$ や \\）をスキップ
      if (ch === '\\') {
        i += 2;
        continue;
      }

      // ディスプレイ数式 $$...$$ は有効記法のためスキップ
      if (ch === '$' && text[i + 1] === '$') {
        let j = i + 2;
        let closed = false;
        while (j < len) {
          if (text[j] === '\\') {
            j += 2;
            continue;
          }
          if (text[j] === '$' && text[j + 1] === '$') {
            closed = true;
            i = j + 2;
            break;
          }
          j += 1;
        }
        if (!closed) {
          i += 2;
        }
        continue;
      }

      // 単一の $ を検出したら、同一段落内で対応する単一の $ を探す
      if (ch === '$') {
        let j = i + 1;
        let foundEnd = -1;
        while (j < len) {
          if (text[j] === '\\') {
            j += 2;
            continue;
          }
          // 段落区切り（空行）を跨いだ場合は対応付けない
          if (text[j] === '\n' && text[j + 1] === '\n') {
            break;
          }
          if (text[j] === '$') {
            if (text[j + 1] === '$') {
              break;
            }
            foundEnd = j;
            break;
          }
          j += 1;
        }

        if (foundEnd !== -1 && foundEnd > i + 1) {
          const inner = text.slice(i + 1, foundEnd);
          // 空白のみの $   $ は誤検出防止のため除外
          if (inner.trim().length > 0) {
            spans.push({ start: i, end: foundEnd + 1, inner });
          }
          i = foundEnd + 1;
          continue;
        }
      }

      i += 1;
    }

    return spans;
  }

  function convertDollarToParen(text) {
    const spans = findInlineDollarSpans(text);
    if (spans.length === 0) return text;

    let result = '';
    let cursor = 0;
    for (const span of spans) {
      result += text.slice(cursor, span.start);
      result += `\\(${span.inner}\\)`;
      cursor = span.end;
    }
    result += text.slice(cursor);
    return result;
  }

  function updateDollarDiagnostic(text) {
    const spans = findInlineDollarSpans(text);
    if (spans.length > 0) {
      dollarCountEl.textContent = String(spans.length);
      diagDollarEl.classList.remove('hidden');
    } else {
      diagDollarEl.classList.add('hidden');
    }
  }

  // ------------------------------------------------------------------------
  // MathJax 構文エラー & 横幅超過（スマホ幅はみ出し）チェック
  // ------------------------------------------------------------------------
  function updateMathJaxErrorDiagnostic() {
    const errorNodes = previewOutput.querySelectorAll('mjx-merror');
    if (errorNodes.length === 0) {
      diagErrorEl.classList.add('hidden');
      errorSummaryEl.textContent = '';
      return;
    }

    const messages = [];
    errorNodes.forEach((node) => {
      const msg = (node.getAttribute('data-mjx-error') || node.textContent || '構文エラー').trim();
      if (msg && !messages.includes(msg)) {
        messages.push(msg);
      }
    });

    errorCountEl.textContent = String(errorNodes.length);
    errorSummaryEl.textContent = messages.slice(0, 3).join(' / ') + (messages.length > 3 ? ' ...' : '');
    diagErrorEl.classList.remove('hidden');
  }

  function updateOverflowDiagnostic() {
    const containers = previewOutput.querySelectorAll('mjx-container');
    containers.forEach((el) => el.classList.remove('mjx-overflow-warning'));

    if (containers.length === 0 || !textarea.value.trim()) {
      diagOverflowEl.classList.add('hidden');
      return;
    }

    const outputStyle = window.getComputedStyle(previewOutput);
    const padLeft = parseFloat(outputStyle.paddingLeft) || 0;
    const padRight = parseFloat(outputStyle.paddingRight) || 0;
    const contentWidth = previewOutput.clientWidth - padLeft - padRight;
    const outputRect = previewOutput.getBoundingClientRect();
    const contentRight = outputRect.right - padRight + previewFrame.scrollLeft;

    let overflowCount = 0;
    containers.forEach((mjx) => {
      const rect = mjx.getBoundingClientRect();
      const mjxRight = rect.right + previewFrame.scrollLeft;
      const exceedsWidth = rect.width > contentWidth + 1 || mjx.scrollWidth > contentWidth + 1;
      const exceedsRightEdge = mjxRight > contentRight + 1;

      if (exceedsWidth || exceedsRightEdge) {
        mjx.classList.add('mjx-overflow-warning');
        overflowCount += 1;
      }
    });

    if (overflowCount > 0) {
      overflowWidthLabelEl.textContent = currentWidthLabel;
      overflowCountEl.textContent = String(overflowCount);
      diagOverflowEl.classList.remove('hidden');
    } else {
      diagOverflowEl.classList.add('hidden');
    }
  }

  // ------------------------------------------------------------------------
  // ステータス表示・統計更新
  // ------------------------------------------------------------------------
  function setMathJaxStatus(state, label) {
    mathJaxState = state;
    mathjaxStatusEl.textContent = label;
    mathjaxStatusEl.className = 'status-pill';
    if (state === 'loading') {
      mathjaxStatusEl.classList.add('status-loading');
    } else if (state === 'ready') {
      mathjaxStatusEl.classList.add('status-ready');
    } else {
      mathjaxStatusEl.classList.add('status-error');
    }
  }

  function updateEditorStats(text) {
    const chars = text.length;
    const lines = text.length === 0 ? 1 : text.split('\n').length;
    charCountEl.textContent = `${chars.toLocaleString()} 文字`;
    lineCountEl.textContent = `${lines.toLocaleString()} 行`;
  }

  // ------------------------------------------------------------------------
  // プレビュー描画（MathJax v3 typesetPromise を直列実行）
  // ------------------------------------------------------------------------
  function renderPreview() {
    const rawText = textarea.value;
    const mode = inputModeSelect.value;
    const seq = ++renderSeq;

    updateEditorStats(rawText);
    updateDollarDiagnostic(rawText);

    const html = mode === 'html'
      ? (rawText.trim() ? sanitizeWordPressHtml(rawText) : '<p class="preview-placeholder">上の入力欄にHTMLやTeXコードを入力すると、ここにリアルタイムでレンダリング結果が表示されます。</p>')
      : formatPlainTextWithTeX(rawText);

    renderChain = renderChain.then(async () => {
      if (seq !== renderSeq) return;

      const startTime = performance.now();

      if (mathJaxState === 'ready' && window.MathJax && typeof window.MathJax.typesetClear === 'function') {
        window.MathJax.typesetClear([previewOutput]);
      }

      previewOutput.innerHTML = html;

      if (!rawText.trim()) {
        diagErrorEl.classList.add('hidden');
        diagOverflowEl.classList.add('hidden');
        renderTimeEl.textContent = '';
        return;
      }

      if (mathJaxState !== 'ready' || !window.MathJax || typeof window.MathJax.typesetPromise !== 'function') {
        renderTimeEl.textContent = mathJaxState === 'error'
          ? 'MathJax未読込のため生テキスト表示'
          : 'MathJax初期化待ち...';
        return;
      }

      try {
        await window.MathJax.typesetPromise([previewOutput]);
        if (seq !== renderSeq) return;

        const elapsed = Math.round(performance.now() - startTime);
        renderTimeEl.textContent = `描画完了 (${elapsed} ms)`;
        updateMathJaxErrorDiagnostic();
        requestAnimationFrame(() => {
          if (seq === renderSeq) {
            updateOverflowDiagnostic();
          }
        });
      } catch (err) {
        if (seq !== renderSeq) return;
        console.error('MathJax typeset error:', err);
        renderTimeEl.textContent = 'レンダリングエラー';
      }
    });
  }

  function scheduleRender() {
    window.clearTimeout(debounceTimer);
    debounceTimer = window.setTimeout(() => {
      renderPreview();
    }, DEBOUNCE_MS);
  }

  // ------------------------------------------------------------------------
  // MathJax v3 ロード監視（window.MathJax は一切カスタマイズしない）
  // ------------------------------------------------------------------------
  function onMathJaxReady() {
    const startupPromise = window.MathJax && window.MathJax.startup && window.MathJax.startup.promise
      ? window.MathJax.startup.promise
      : Promise.resolve();

    startupPromise
      .then(() => {
        setMathJaxStatus('ready', 'MathJax v3 準備完了');
        renderPreview();
      })
      .catch((err) => {
        console.error('MathJax startup error:', err);
        setMathJaxStatus('error', 'MathJax 初期化失敗');
      });
  }

  function initMathJaxWatcher() {
    if (window.MathJax && window.MathJax.typesetPromise) {
      onMathJaxReady();
      return;
    }

    const scriptEl = document.getElementById('MathJax-script');
    if (scriptEl) {
      scriptEl.addEventListener('load', onMathJaxReady);
      scriptEl.addEventListener('error', () => {
        setMathJaxStatus('error', 'MathJax 読込失敗（オフライン等）');
      });
    }

    // loadイベントを取り逃した場合に備えたフォールバック監視
    let attempts = 0;
    const poll = window.setInterval(() => {
      attempts += 1;
      if (window.MathJax && window.MathJax.typesetPromise) {
        window.clearInterval(poll);
        onMathJaxReady();
      } else if (attempts > 120) {
        window.clearInterval(poll);
        if (mathJaxState === 'loading') {
          setMathJaxStatus('error', 'MathJax 読込タイムアウト');
        }
      }
    }, 250);
  }

  // ------------------------------------------------------------------------
  // 補助操作（スニペット挿入・幅切替・サンプル・コピー・クリア）
  // ------------------------------------------------------------------------
  function insertSnippetAtCursor(snippetKey) {
    const spec = SNIPPETS[snippetKey];
    if (!spec) return;

    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const current = textarea.value;
    const selected = current.slice(start, end);

    let insertText = spec.text;
    let cursorPos = start + spec.cursorOffset;

    // 選択中のテキストがある場合は数式デリミタ内に包む
    if (selected) {
      if (snippetKey === 'inline') {
        insertText = `\\( ${selected} \\)`;
        cursorPos = start + insertText.length;
      } else if (snippetKey === 'display') {
        insertText = `\\[\n${selected}\n\\]`;
        cursorPos = start + insertText.length;
      } else if (snippetKey === 'align') {
        insertText = `\\begin{align}\n${selected}\n\\end{align}`;
        cursorPos = start + insertText.length;
      }
    }

    textarea.value = current.slice(0, start) + insertText + current.slice(end);
    textarea.focus();
    textarea.setSelectionRange(cursorPos, cursorPos);
    persistInput();
    scheduleRender();
  }

  function applyPreviewWidth(width, label) {
    currentWidthLabel = label;
    previewFrame.style.maxWidth = width;
    currentWidthLabelEl.textContent = label;
    safeSetStorage(STORAGE_KEY_WIDTH, width);

    widthButtons.forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.width === width);
    });

    // transition (0.2s) 後も含めてはみ出しを再計測
    requestAnimationFrame(() => updateOverflowDiagnostic());
    window.setTimeout(() => updateOverflowDiagnostic(), 230);
  }

  function persistInput() {
    const saved = safeSetStorage(STORAGE_KEY_TEXT, textarea.value);
    if (saved) {
      const now = new Date();
      const hh = String(now.getHours()).padStart(2, '0');
      const mm = String(now.getMinutes()).padStart(2, '0');
      const ss = String(now.getSeconds()).padStart(2, '0');
      autosaveStatusEl.textContent = `自動保存済 (${hh}:${mm}:${ss})`;
    }
  }

  // ------------------------------------------------------------------------
  // イベント登録
  // ------------------------------------------------------------------------
  textarea.addEventListener('input', () => {
    persistInput();
    updateEditorStats(textarea.value);
    updateDollarDiagnostic(textarea.value);
    scheduleRender();
  });

  inputModeSelect.addEventListener('change', () => {
    safeSetStorage(STORAGE_KEY_MODE, inputModeSelect.value);
    renderPreview();
  });

  snippetButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      insertSnippetAtCursor(btn.dataset.snippet);
    });
  });

  widthButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      applyPreviewWidth(btn.dataset.width, btn.dataset.label);
    });
  });

  btnConvertDollar.addEventListener('click', () => {
    const converted = convertDollarToParen(textarea.value);
    if (converted !== textarea.value) {
      textarea.value = converted;
      persistInput();
      renderPreview();
    }
  });

  btnSample.addEventListener('click', () => {
    if (textarea.value.trim() && textarea.value !== SAMPLE_TEXT) {
      const ok = window.confirm('現在の入力内容をサンプル記事で置き換えますか？');
      if (!ok) return;
    }
    inputModeSelect.value = 'text';
    safeSetStorage(STORAGE_KEY_MODE, 'text');
    textarea.value = SAMPLE_TEXT;
    persistInput();
    renderPreview();
  });

  let copyTimer = null;
  btnCopy.addEventListener('click', async () => {
    if (!textarea.value) return;
    try {
      await navigator.clipboard.writeText(textarea.value);
      btnCopy.textContent = 'コピーしました';
      window.clearTimeout(copyTimer);
      copyTimer = window.setTimeout(() => {
        btnCopy.textContent = 'コピー';
      }, 1500);
    } catch {
      textarea.select();
      document.execCommand('copy');
    }
  });

  btnClear.addEventListener('click', () => {
    if (!textarea.value) return;
    const ok = window.confirm('入力内容をすべてクリアしますか？');
    if (!ok) return;
    textarea.value = '';
    persistInput();
    renderPreview();
    textarea.focus();
  });

  window.addEventListener('resize', () => {
    updateOverflowDiagnostic();
  });

  // ------------------------------------------------------------------------
  // 初期化
  // ------------------------------------------------------------------------
  function init() {
    const savedMode = safeGetStorage(STORAGE_KEY_MODE);
    if (savedMode === 'text' || savedMode === 'html') {
      inputModeSelect.value = savedMode;
    }

    const savedWidth = safeGetStorage(STORAGE_KEY_WIDTH);
    if (savedWidth) {
      const matchedBtn = Array.from(widthButtons).find((btn) => btn.dataset.width === savedWidth);
      if (matchedBtn) {
        applyPreviewWidth(matchedBtn.dataset.width, matchedBtn.dataset.label);
      }
    }

    const savedText = safeGetStorage(STORAGE_KEY_TEXT);
    if (savedText !== null && savedText !== '') {
      textarea.value = savedText;
      autosaveStatusEl.textContent = '前回の入力を復元しました';
    } else {
      textarea.value = SAMPLE_TEXT;
      autosaveStatusEl.textContent = 'サンプル表示中';
    }

    initMathJaxWatcher();
    renderPreview();
  }

  init();
})();
